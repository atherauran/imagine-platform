import test from 'node:test'
import assert from 'node:assert/strict'
import { onRequest } from '../functions/api/workspace/[[path]].ts'

test('anonymous session checks stay at the edge, valid cookies reach the backend', async () => {
  const calls = []
  const env = {
    IMAGINE_PROXY_KEY: 'test',
    IMAGINE_BACKEND: {
      fetch: async (request) => {
        calls.push(request)
        return Response.json({ id: 'verified' })
      },
    },
  }
  const base = 'https://local/api/workspace/'
  for (const cookie of ['', 'unrelated=1', 'imagine_session=invalid']) {
    const response = await onRequest({
      request: new Request(base + 'session', { headers: { Cookie: cookie } }),
      env,
    })
    assert.deepEqual(await response.json(), { id: null })
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
  }
  assert.equal(calls.length, 0)
  const cookie = 'other=1; imagine_session=' + 'a'.repeat(43)
  const authenticated = await onRequest({
    request: new Request(base + 'session', { headers: { Cookie: cookie } }),
    env,
  })
  assert.deepEqual(await authenticated.json(), { id: 'verified' })
  assert.equal(calls[0].headers.get('Cookie'), cookie)
  await onRequest({ request: new Request(base + 'sync'), env })
  assert.equal(calls.length, 2)
})
