/** Fixed same-origin destination. Never forward credentials through redirects. */
export function backendPath(path: string): string {
  if (
    !/^\/api\/(?:auth\/(?:register|login|refresh|logout|me)|conversations(?:\/[\da-f-]{36}(?:\/messages)?)?)(?:\?[A-Za-z0-9_%=&.-]*)?$/i.test(
      path,
    )
  ) {
    throw new HttpError(0)
  }
  return path
}

/** Public copy is local; response bodies and exception messages never become UI errors. */
export class HttpError extends Error {
  constructor(readonly status: number) {
    super(
      status === 401
        ? 'Your session is no longer available. Sign in again.'
        : status === 403
          ? 'This browser origin was rejected. Check the server configuration.'
          : status === 404
            ? 'This conversation is no longer available.'
            : status === 409
              ? 'The saved data changed. Reload and review before trying again.'
              : status === 429
                ? 'Too many requests. Wait before trying again.'
                : status === 400
                  ? 'Check the supplied values.'
                  : 'Could not complete the request. Check your connection and retry manually.',
    )
  }
}
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value)

/** Ten-second total deadline includes body reading; 204 has no JSON body. */
export async function jsonRequest(
  path: string,
  init: RequestInit,
  signal: AbortSignal,
): Promise<unknown> {
  backendPath(path)
  if (signal.aborted) throw new HttpError(0)
  const controller = new AbortController()
  let cancel = () => {}
  let timer: ReturnType<typeof setTimeout> | undefined
  const cancelled = new Promise<never>((_, reject) => {
    cancel = () => {
      controller.abort()
      reject(new HttpError(0))
    }
    signal.addEventListener('abort', cancel, { once: true })
    timer = setTimeout(cancel, 10_000)
  })
  try {
    return await Promise.race([
      cancelled,
      (async () => {
        const response = await fetch(path, {
          ...init,
          signal: controller.signal,
          cache: 'no-store',
          redirect: 'error',
        })
        if (!response.ok) throw new HttpError(response.status)
        if (response.status === 204) return undefined
        return (await response.json()) as unknown
      })(),
    ])
  } catch (error) {
    throw error instanceof HttpError ? error : new HttpError(0)
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
  }
}

/** A session supplies this capability; API modules never own session state. */
export type Authorize = <T>(
  method: string,
  signal: AbortSignal,
  operation: (token: string, signal: AbortSignal) => Promise<T>,
) => Promise<T>
