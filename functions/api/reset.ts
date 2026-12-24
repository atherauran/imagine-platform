type Config = {
  VITE_SUPABASE_URL: string
  VITE_SUPABASE_PUBLISHABLE_KEY: string
  SUPABASE_SECRET_KEY: string
}
export async function onRequestPost({ request, env }: { request: Request; env: Config }) {
  const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key, SUPABASE_SECRET_KEY: secret } = env
  if (!secret || !url || !key) return new Response(null, { status: 503 })
  const authorization = request.headers.get('Authorization')
  if (!authorization) return new Response(null, { status: 401 })
  const headers = { authorization, apikey: key }
  const user = await fetch(url + '/auth/v1/user', { headers })
  if (!user.ok) return new Response(null, { status: 401 })
  const { id } = await user.json()
  const member = await fetch(url + '/rest/v1/members?select=role,status&id=eq.' + id, { headers })
  const admin = member.ok && (await member.json())[0]
  if (admin?.role !== 'admin' || admin.status !== 'active') return new Response(null, { status: 403 })
  const { target, password } = await request.json()
  if (
    typeof target !== 'string' ||
    !/^[-a-f0-9]{36}$/.test(target) ||
    typeof password !== 'string' ||
    password.length < 8 ||
    target === id
  )
    return new Response(null, { status: 400 })
  const result = await fetch(url + '/auth/v1/admin/users/' + target, {
    method: 'PUT',
    headers: {
      apikey: secret,
      'Content-Type': 'application/json',
      ...(secret.startsWith('eyJ') ? { authorization: 'Bearer ' + secret } : {}),
    },
    body: JSON.stringify({ password }),
  })
  return new Response(null, { status: result.ok ? 204 : 400 })
}
