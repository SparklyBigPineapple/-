import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

const MAX_REDIRECTS = 3

export class OutboundUrlError extends Error {
  code: 'INVALID_URL' | 'UNSAFE_URL' | 'REDIRECT_LIMIT' | 'CHECK_FAILED'

  constructor(
    message: string,
    code: 'INVALID_URL' | 'UNSAFE_URL' | 'REDIRECT_LIMIT' | 'CHECK_FAILED',
  ) {
    super(message)
    this.name = 'OutboundUrlError'
    this.code = code
  }
}

type LookupAddress = { address: string; family: number }
type Resolver = (hostname: string) => Promise<LookupAddress[]>

const defaultResolver: Resolver = async (hostname) => lookup(hostname, {
  all: true,
  verbatim: true,
})

function parseHttpUrl(value: string) {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new OutboundUrlError('URL 格式不正确', 'INVALID_URL')
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new OutboundUrlError('项目地址必须是有效的 HTTP 或 HTTPS URL', 'INVALID_URL')
  }
  if (url.username || url.password) {
    throw new OutboundUrlError('URL 不能包含用户名或密码', 'INVALID_URL')
  }
  return url
}

function isPublicIpv4(address: string) {
  const parts = address.split('.').map(Number)
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false
  }
  const [a, b, c] = parts
  return !(
    a === 0
    || a === 10
    || a === 127
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 0 && (c === 0 || c === 2))
    || (a === 192 && b === 88 && c === 99)
    || (a === 192 && b === 168)
    || (a === 198 && (b === 18 || b === 19))
    || (a === 198 && b === 51 && c === 100)
    || (a === 203 && b === 0 && c === 113)
    || a >= 224
  )
}

function isLoopbackIpv4(address: string) {
  const parts = address.split('.').map(Number)
  return parts.length === 4 && parts[0] === 127
    && parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)
}

function parseIpv6(address: string) {
  const normalized = address.toLowerCase().split('%')[0]
  const halves = normalized.split('::')
  if (halves.length > 2) return null
  const left = halves[0] ? halves[0].split(':') : []
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const parseGroups = (groups: string[]) => {
    if (groups.at(-1)?.includes('.')) {
      const ipv4 = groups.pop()!.split('.').map(Number)
      if (ipv4.length !== 4 || ipv4.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
        throw new Error('invalid IPv4')
      }
      groups.push(
        ((ipv4[0] << 8) | ipv4[1]).toString(16),
        ((ipv4[2] << 8) | ipv4[3]).toString(16),
      )
    }
    return groups.map((group) => {
      if (!/^[0-9a-f]{1,4}$/.test(group)) throw new Error('invalid IPv6')
      return Number.parseInt(group, 16)
    })
  }
  try {
    const leftGroups = parseGroups(left)
    const rightGroups = parseGroups(right)
    const missing = 8 - leftGroups.length - rightGroups.length
    if (halves.length === 1 && missing !== 0) return null
    if (halves.length === 2 && missing < 1) return null
    return [...leftGroups, ...Array(Math.max(0, missing)).fill(0), ...rightGroups]
  } catch {
    return null
  }
}

function isPublicIpv6(address: string) {
  const groups = parseIpv6(address)
  if (!groups || groups.length !== 8) return false
  const allZeroPrefix = groups.slice(0, 5).every((group) => group === 0)
  const isMappedIpv4 = allZeroPrefix && groups[5] === 0xffff
  if (isMappedIpv4) {
    const ipv4 = `${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`
    return isPublicIpv4(ipv4)
  }
  // Public IPv6 unicast currently starts at 2000::/3. Exclude transition
  // ranges that can embed or route to private IPv4 destinations.
  if ((groups[0] & 0xe000) !== 0x2000) return false
  if (groups[0] === 0x2001 && groups[1] === 0x0000) return false
  if (groups[0] === 0x2001 && groups[1] === 0x0db8) return false
  if (groups[0] === 0x2002) return false
  if (groups[0] === 0x3fff && groups[1] < 0x1000) return false
  return true
}

function isLoopbackAddress(address: string) {
  const normalized = address.toLowerCase().split('%')[0]
  if (isIP(normalized) === 4) return isLoopbackIpv4(normalized)
  if (isIP(normalized) !== 6) return false
  const groups = parseIpv6(normalized)
  if (!groups || groups.length !== 8) return false
  const allZeroPrefix = groups.slice(0, 5).every((group) => group === 0)
  if (allZeroPrefix && groups[5] === 0xffff) {
    const ipv4 = `${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`
    return isLoopbackIpv4(ipv4)
  }
  return groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1
}

export function isPublicAddress(address: string) {
  const version = isIP(address)
  if (version === 4) return isPublicIpv4(address)
  if (version === 6) return isPublicIpv6(address)
  return false
}

function isLiteralLoopbackUrl(url: URL) {
  const hostname = url.hostname.replace(/^\[|\]$/g, '')
  return isIP(hostname) !== 0 && isLoopbackAddress(hostname)
}

async function assertPublicDestination(url: URL, resolver: Resolver) {
  const hostname = url.hostname.replace(/^\[|\]$/g, '')
  if (hostname.toLowerCase() === 'localhost' || hostname.toLowerCase().endsWith('.localhost')) {
    throw new OutboundUrlError('健康检查不允许访问本机或内网地址', 'UNSAFE_URL')
  }

  if (isIP(hostname)) {
    if (!isPublicAddress(hostname)) {
      throw new OutboundUrlError('健康检查不允许访问本机或内网地址', 'UNSAFE_URL')
    }
    return
  }

  let addresses: LookupAddress[]
  try {
    addresses = await resolver(hostname)
  } catch {
    throw new OutboundUrlError('项目地址无法解析', 'CHECK_FAILED')
  }
  if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) {
    throw new OutboundUrlError('健康检查不允许访问本机或内网地址', 'UNSAFE_URL')
  }
}

async function assertCheckDestination(url: URL, resolver: Resolver) {
  // A literal loopback address cannot change through DNS rebinding.
  if (isLiteralLoopbackUrl(url)) return
  await assertPublicDestination(url, resolver)
}

export async function fetchPublicHttp(
  value: string,
  init: RequestInit = {},
  resolver: Resolver = defaultResolver,
) {
  let url = parseHttpUrl(value)
  let redirects = 0
  while (true) {
    await assertPublicDestination(url, resolver)
    const response = await fetch(url, {
      ...init,
      redirect: 'manual',
      headers: {
        Accept: '*/*',
        'User-Agent': 'ProjectHub-HealthCheck/1.0',
        ...(init.headers ?? {}),
      },
    })
    if (![301, 302, 303, 307, 308].includes(response.status)) return response
    const location = response.headers.get('location')
    if (!location) return response
    redirects += 1
    if (redirects > MAX_REDIRECTS) {
      throw new OutboundUrlError('健康检查重定向次数过多', 'REDIRECT_LIMIT')
    }
    try {
      url = parseHttpUrl(new URL(location, url).toString())
    } catch {
      throw new OutboundUrlError('健康检查重定向到无效地址', 'UNSAFE_URL')
    }
  }
}

export async function fetchProjectHealth(
  value: string,
  init: RequestInit = {},
  resolver: Resolver = defaultResolver,
) {
  const url = parseHttpUrl(value)
  await assertCheckDestination(url, resolver)
  return fetch(url, {
    ...init,
    // Health probes must not follow redirects into a different destination.
    redirect: 'manual',
    headers: {
      Accept: '*/*',
      'User-Agent': 'ProjectHub-HealthCheck/1.0',
      ...(init.headers ?? {}),
    },
  })
}

export function isLocalHttpUrl(value: string) {
  try {
    return isLiteralLoopbackUrl(parseHttpUrl(value))
  } catch {
    return false
  }
}

export function validateHttpUrl(value: unknown) {
  if (value == null || value === '') return ''
  try {
    return parseHttpUrl(String(value)).toString()
  } catch (error) {
    if (error instanceof OutboundUrlError && error.code === 'INVALID_URL') {
      if (String(value).trim() === '') return ''
      throw new Error(error.message)
    }
    throw new Error('项目地址必须是有效的 HTTP 或 HTTPS URL')
  }
}
