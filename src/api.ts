const prefix = '/api/workspace'
export const workspaceEnabled = import.meta.env.VITE_WORKSPACE === '1'
export const workspaceUrl = (path: string) => prefix + path

const listeners = new Set<(id?: string | null) => void>()
type SessionBootstrap = { response?: Promise<Response | undefined>; channel: BroadcastChannel }
const bootstrap = (window as Window & { __imagineBootstrap?: SessionBootstrap }).__imagineBootstrap
const tabs = workspaceEnabled ? (bootstrap?.channel ?? new BroadcastChannel('imagine-session')) : null
const notify = (id?: string | null) => listeners.forEach((listener) => listener(id))
if (tabs)
  tabs.onmessage = () => {
    if (bootstrap) bootstrap.response = undefined
    notify()
  }

export function watchSession(listener: (id?: string | null) => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message)
  }
}

export async function request<T = void>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const body = data instanceof Blob ? data : JSON.stringify(data)
  const headers: Record<string, string> = {}
  if (method !== 'GET') headers['X-Imagine-Request'] = '1'
  if (body !== undefined) headers['Content-Type'] = body instanceof Blob ? body.type : 'application/json'
  const earlySession = method === 'GET' && path === '/session' ? bootstrap?.response : undefined
  if (earlySession && bootstrap) bootstrap.response = undefined
  const response =
    (await earlySession) ??
    (await fetch(workspaceUrl(path), {
      method,
      headers,
      body,
      cache: 'no-store',
    }))
  if (!response.ok) {
    if (response.status === 401 && path !== '/login') notify()
    const error = await response.json().catch(() => null)
    throw new ApiError(error?.message || 'Workspace unavailable', error?.code)
  }
  return (response.status === 204 ? undefined : await response.json()) as T
}

export async function authenticate(path: '/signup' | '/login' | '/logout', data?: unknown) {
  const result = await request<{ id: string } | undefined>(path, 'POST', data)
  notify(path === '/logout' ? null : result?.id)
  tabs?.postMessage('session')
}
