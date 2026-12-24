// Restrict the public cache to the exact FTCScout resources used by the client.
const allowed = /^(team\/[1-9]\d{0,5}|event\/[A-Z0-9]{2,24}|teams\/search|events\/search\/2026)$/

// Fetch each view in one upstream request. Only expose these fixed season queries.
const standings = `teamNumber eventCode stats { ... on TeamEventStats2026 {
  rank rp wins losses ties avg { autoPoints dcPoints tips } opr { totalPointsNp }
} }`
function queryFor(path: string) {
  const [kind, id] = path.split('/')
  if (kind === 'event')
    return `{ result: eventByCode(season: 2026, code: "${id}") {
    name code start end location { city venue country }
    teams { ${standings} }
    matches { id hasBeenPlayed series tournamentLevel scheduledStartTime actualStartTime
      teams { teamNumber alliance station }
      scores { ... on MatchScores2026 { red { totalPoints } blue { totalPoints } } }
    }
  } }`
  if (kind === 'team')
    return `{ result: teamByNumber(number: ${id}) {
    number name schoolName rookieYear location { city country }
    events(season: 2026) { ${standings} }
  } }`
}
type CacheLike = {
  match: (r: Request) => Promise<Response | undefined>
  put: (r: Request, v: Response) => Promise<void>
}
const memory = new Map<string, { until: number; response: Response }>()
const pending = new Map<string, Promise<Response>>()
let nextRequest = 0
export async function onRequestGet({ request }: { request: Request }) {
  const url = new URL(request.url),
    path = url.searchParams.get('path') || '',
    q = url.searchParams.get('q')?.trim()
  if (!allowed.test(path) || path.includes('search') !== !!q || (q?.length ?? 0) > 80)
    return new Response(null, { status: 400 })
  const endpoint =
    'https://api.ftcscout.org/rest/v1/' +
    path +
    (q ? '?searchText=' + encodeURIComponent(q) + '&limit=40' : '')
  const query = queryFor(path)
  const ttl = path.startsWith('event/') ? 60 : query ? 300 : 600
  const cache = (globalThis.caches as unknown as { default?: CacheLike })?.default
  url.search = new URLSearchParams({ path, q: q || '' }).toString()
  const key = new Request(url)
  const hit = await cache?.match(key)
  if (hit) return hit
  const saved = memory.get(endpoint)
  if (saved && saved.until > Date.now()) return saved.response.clone()
  const running = pending.get(endpoint)
  if (running) return (await running).clone()
  async function get() {
    const now = Date.now(),
      wait = Math.max(0, nextRequest - now)
    if (wait > 8000) return new Response(null, { status: 429 })
    nextRequest = now + wait + 800
    if (wait) await new Promise((r) => setTimeout(r, wait))
    try {
      const upstream = await fetch(query ? 'https://api.ftcscout.org/graphql' : endpoint, {
        ...(query ? { method: 'POST', body: JSON.stringify({ query }) } : {}),
        headers: {
          ...(query ? { 'Content-Type': 'application/json' } : {}),
          'User-Agent': 'ImaginePlatform/1.0 FTC Team 19682',
        },
        signal: AbortSignal.timeout(4500),
      })
      if (!upstream.ok) return new Response(null, { status: upstream.status })
      const body = await upstream.json()
      if (query && body.errors?.length) return new Response(null, { status: 502 })
      const data = query ? body.data?.result : body
      if (!data) return new Response(null, { status: 404 })
      if (query) {
        Object.assign(data, data.location)
        delete data.location
      }
      const result = Response.json(
        { data, at: Date.now() },
        { headers: { 'Cache-Control': 'public, max-age=' + ttl } },
      )
      if (cache) await cache.put(key, result.clone())
      else {
        if (memory.size >= 80) memory.delete(memory.keys().next().value!)
        memory.set(endpoint, { until: Date.now() + ttl * 1000, response: result.clone() })
      }
      return result
    } catch {
      return new Response(null, { status: 502 })
    }
  }
  const work = get()
  pending.set(endpoint, work)
  try {
    return (await work).clone()
  } finally {
    pending.delete(endpoint)
  }
}
