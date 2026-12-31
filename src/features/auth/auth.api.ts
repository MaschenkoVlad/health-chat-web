import { HttpError, isRecord, isUuid, jsonRequest } from '@/shared/api/http'
export interface User {
  readonly id: string
  readonly email: string
}
export interface Credentials {
  email: string
  password: string
}
export type SessionState =
  { status: 'restoring' | 'guest' | 'unavailable' } | { status: 'authenticated'; user: User }
export function parseUser(value: unknown): User {
  if (
    !isRecord(value) ||
    !isUuid(value.id) ||
    typeof value.email !== 'string' ||
    !validEmail(value.email)
  )
    throw new HttpError(0)
  return { id: value.id, email: value.email }
}
export const normalizeEmail = (email: string) => email.trim().toLowerCase()
export const validEmail = (email: string) =>
  email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
export const validPassword = (password: string) =>
  [...password].length >= 15 && [...password].length <= 128

/** Cookie transport is restricted to four auth POSTs; Origin is browser-owned. */
export async function authPost(
  action: 'login' | 'register' | 'refresh' | 'logout',
  signal: AbortSignal,
  credentials?: Credentials,
) {
  const body = await jsonRequest(
    `/api/auth/${action}`,
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'HealthBeautyAI' },
      body: JSON.stringify(
        credentials
          ? { email: normalizeEmail(credentials.email), password: credentials.password }
          : {},
      ),
    },
    signal,
  )
  if (action === 'logout') return null
  if (
    !isRecord(body) ||
    typeof body.accessToken !== 'string' ||
    !body.accessToken ||
    /[\r\n]/.test(body.accessToken) ||
    typeof body.expiresIn !== 'number' ||
    !Number.isFinite(body.expiresIn) ||
    body.expiresIn <= 0
  )
    throw new HttpError(0)
  return { user: parseUser(body.user), accessToken: body.accessToken, expiresIn: body.expiresIn }
}
