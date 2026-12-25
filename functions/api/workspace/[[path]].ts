type Config = {
  IMAGINE_BACKEND?: { fetch(request: Request): Promise<Response> }
  IMAGINE_PROXY_KEY?: string
}

export async function onRequest({ request, env }: { request: Request; env: Config }) {
  const unavailable = () =>
    Response.json(
      { message: 'Workspace unavailable' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )

  if (!env.IMAGINE_BACKEND || !env.IMAGINE_PROXY_KEY) return unavailable()

  const incoming = new URL(request.url)
  // A missing or malformed session cookie cannot identify a member.
  if (
    request.method === 'GET' &&
    incoming.pathname === '/api/workspace/session' &&
    !/(?:^|;\s*)imagine_session=[\w-]{43}(?:;|$)/.test(request.headers.get('Cookie') || '')
  ) {
    return Response.json({ id: null }, { headers: { 'Cache-Control': 'no-store' } })
  }

  const target = new URL('http://localhost:17826')
  target.pathname = incoming.pathname
  target.search = incoming.search

  const headers = new Headers({
    'X-Imagine-Proxy-Key': env.IMAGINE_PROXY_KEY,
    'X-Imagine-Client-IP': request.headers.get('CF-Connecting-IP') || '',
  })
  for (const name of ['Cookie', 'Content-Type', 'X-Imagine-Request']) {
    const value = request.headers.get(name)
    if (value) headers.set(name, value)
  }

  try {
    return await env.IMAGINE_BACKEND.fetch(
      new Request(target, { method: request.method, headers, body: request.body, redirect: 'manual' }),
    )
  } catch {
    return unavailable()
  }
}
