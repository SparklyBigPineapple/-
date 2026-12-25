import type { NextFunction, Request, Response } from 'express'
import jwt from 'jsonwebtoken'
import { COOKIE_NAME, JWT_SECRET } from './config'
import { db } from './db'

export type AuthUser = { id: number; name: string; email: string }

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser
    }
  }
}

export function createSession(userId: number) {
  return jwt.sign({ sub: userId }, JWT_SECRET, { expiresIn: '7d' })
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies[COOKIE_NAME] as string | undefined
  if (!token) return res.status(401).json({ message: '请先登录' })
  try {
    const payload = jwt.verify(token, JWT_SECRET)
    const userId = typeof payload === 'string' ? 0 : Number(payload.sub)
    const user = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(userId) as AuthUser | undefined
    if (!user) return res.status(401).json({ message: '登录状态已失效' })
    req.user = user
    next()
  } catch {
    return res.status(401).json({ message: '登录状态已失效' })
  }
}
