import assert from 'node:assert/strict'
import http from 'node:http'
import { after, before, test } from 'node:test'
import { fetchProjectHealth, fetchPublicHttp, isLocalHttpUrl, isPublicAddress, validateHttpUrl } from './outbound-url'

let server: http.Server
let baseUrl = ''

before(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/redirect') {
      res.writeHead(302, { Location: 'http://127.0.0.1/internal' })
      res.end()
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/plain' })
    res.end('ok')
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  assert(address && typeof address !== 'string')
  baseUrl = `http://127.0.0.1:${address.port}`
})

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  })
})

test('outbound URL validation rejects credentials and unsupported schemes', () => {
  assert.equal(validateHttpUrl(''), '')
  assert.equal(validateHttpUrl('https://example.com/path'), 'https://example.com/path')
  assert.throws(() => validateHttpUrl('javascript:alert(1)'), /HTTP 或 HTTPS/)
  assert.throws(() => validateHttpUrl('https://admin:secret@example.com'), /用户名或密码/)
})

test('private, loopback and special IP ranges are classified as non-public', () => {
  for (const address of [
    '127.0.0.1',
    '10.0.0.1',
    '172.16.1.1',
    '192.168.1.1',
    '169.254.169.254',
    '0.0.0.0',
    '224.0.0.1',
    '::1',
    'fc00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '2002:7f00:1::',
  ]) {
    assert.equal(isPublicAddress(address), false, address)
  }
  for (const address of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) {
    assert.equal(isPublicAddress(address), true, address)
  }
})

test('outbound health checks reject direct and redirected private destinations', async () => {
  await assert.rejects(
    fetchPublicHttp(`${baseUrl}/health`),
    /本机或内网地址/,
  )
  await assert.rejects(
    fetchPublicHttp('http://localhost/health'),
    /本机或内网地址/,
  )
  await assert.rejects(
    fetchPublicHttp('http://169.254.169.254/latest/meta-data'),
    /本机或内网地址/,
  )
  await assert.rejects(
    fetchPublicHttp(`${baseUrl}/redirect`, {}, async () => [
      { address: '93.184.216.34', family: 4 },
    ]),
    /本机或内网地址/,
  )
})

test('local health checks allow only literal loopback URLs and do not follow redirects', async () => {
  assert.equal(isLocalHttpUrl(`${baseUrl}/health`), true)
  assert.equal(isLocalHttpUrl('http://[::1]:8080/'), true)
  assert.equal(isLocalHttpUrl('http://localhost:8080/'), false)
  assert.equal(isLocalHttpUrl('http://10.0.0.1/'), false)

  const response = await fetchProjectHealth(`${baseUrl}/health`)
  assert.equal(response.status, 200)
  assert.equal(await response.text(), 'ok')

  const redirect = await fetchProjectHealth(`${baseUrl}/redirect`)
  assert.equal(redirect.status, 302)
  assert.equal(redirect.headers.get('location'), 'http://127.0.0.1/internal')

  await assert.rejects(
    fetchProjectHealth('http://169.254.169.254/latest/meta-data'),
    /本机或内网地址/,
  )
})
