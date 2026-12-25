type Config = {
  IMAGINE_ORIGIN?: string
  IMAGINE_PROXY_KEY?: string
}

export async function onRequest({ request, env }: { request: Request; env: Config }) {
  const unavailable = () =>
    Response.json(
      { message: 'Workspace unavailable' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  if (!env.IMAGINE_ORIGIN || !env.IMAGINE_PROXY_KEY) return unavailable()
  const url = new URL(request.url)
  const headers = new Headers({
    'X-Imagine-Proxy-Key': env.IMAGINE_PROXY_KEY,
    'X-Imagine-Client-IP': request.headers.get('CF-Connecting-IP') || '',
  })
  for (const name of ['Cookie', 'Content-Type', 'X-Imagine-Request']) {
    const value = request.headers.get(name)
    if (value) headers.set(name, value)
  }
  try {
    const origin = new URL(env.IMAGINE_ORIGIN)
    if (origin.protocol !== 'https:') return unavailable()
    origin.pathname = url.pathname
    origin.search = url.search
    return await fetch(origin, {
      method: request.method,
      headers,
      body: request.body,
      redirect: 'manual',
      signal: request.signal,
    })
  } catch {
    return unavailable()
  }
}
