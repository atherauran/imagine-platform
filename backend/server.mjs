import { createServer } from 'node:http'
import { createHash, randomBytes, scrypt as derive, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { asMember, pool, transaction } from './db.mjs'

const prefix = '/api/workspace'
const cookie = 'imagine_session'
const proxyKey = process.env.IMAGINE_PROXY_KEY
const secure = process.env.IMAGINE_INSECURE_LOCAL !== '1'
if (secure && !proxyKey) throw Error('Set IMAGINE_PROXY_KEY for HTTPS production access.')
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const statuses = ['pending', 'active', 'disabled']
const roles = ['member', 'admin']
const scrypt = promisify(derive)
const digest = (value) => createHash('sha256').update(value).digest('hex')
const proxyDigest = proxyKey && Buffer.from(digest(proxyKey))
const recordFields = 'id,kind,data,author,editor,created,updated,version,deleted'
const subscriptions = new Set()
const attempts = new Map()

class HttpError extends Error {
  constructor(status, message, code) {
    super(message)
    this.status = status
    this.code = code
  }
}

function requireValue(condition, status = 400, message = 'Invalid request') {
  if (!condition) throw new HttpError(status, message)
}

async function body(req, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > limit) {
      req.resume()
      throw new HttpError(413, 'Request too large')
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size)
}

async function json(req, limit = 4096) {
  requireValue(req.headers['content-type'] === 'application/json', 415, 'Expected JSON')
  const bytes = await body(req, limit)
  let value
  try {
    value = JSON.parse(bytes.toString('utf8'))
  } catch {
    throw new HttpError(400, 'Invalid JSON')
  }
  requireValue(value && typeof value === 'object' && !Array.isArray(value))
  return value
}

function send(res, status, value) {
  res.statusCode = status
  if (value === undefined) return res.end()
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(value))
}

function setCookie(res, token) {
  res.setHeader(
    'Set-Cookie',
    `${cookie}=${token}; Path=${prefix}; HttpOnly; SameSite=Strict; Max-Age=${token ? 2592000 : 0}${secure ? '; Secure' : ''}`,
  )
}

function hashOfCookie(req) {
  const token = req.headers.cookie?.match(/(?:^|;\s*)imagine_session=([\w-]{43})(?:;|$)/)?.[1]
  return token ? digest(token) : null
}

async function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  const hash = await scrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
  return salt + ':' + hash.toString('hex')
}

function checkPassword(password) {
  requireValue(
    typeof password === 'string' && password.length >= 8 && Buffer.byteLength(password) <= 512,
    400,
    'Use a password between 8 and 512 bytes',
  )
}

async function newSession(db, id) {
  const token = randomBytes(32).toString('base64url')
  await db.query('insert into private.sessions(token_hash,member_id) values ($1,$2)', [digest(token), id])
  return token
}

function rateLimit(key, max) {
  const now = Date.now()
  const entry = attempts.get(key)
  if (entry && entry.until > now) {
    requireValue(entry.count < max, 429, 'Too many attempts. Try again in a few minutes.')
    entry.count++
  } else {
    if (attempts.size >= 4096) attempts.delete(attempts.keys().next().value)
    attempts.set(key, { count: 1, until: now + 300000 })
  }
}

async function authenticate(req, res, signup) {
  const clientIp = proxyKey ? req.headers['x-imagine-client-ip'] : req.socket.remoteAddress
  rateLimit('ip:' + clientIp, 30)
  const { name: raw, password } = await json(req)
  checkPassword(password)
  const name = typeof raw === 'string' ? raw.normalize('NFKC').trim() : ''
  requireValue(name.length >= 1 && name.length <= 24, 400, 'Enter a name of up to 24 characters')
  const login = name.toLowerCase()
  rateLimit('login:' + login, 10)
  const { id, token } = await transaction(async (db) => {
    if (signup) {
      const passwordDigest = await passwordHash(password)
      const {
        rows: [member],
      } = await db.query('insert into public.members(name) values ($1) returning id', [name])
      await db.query('insert into private.credentials values ($1,$2,$3)', [member.id, login, passwordDigest])
      return { id: member.id, token: await newSession(db, member.id) }
    }
    const {
      rows: [account],
    } = await db.query('select member_id,password from private.credentials where login=$1 for share', [login])
    const expected = account?.password ?? '0'.repeat(32) + ':' + '0'.repeat(128)
    const actual = await passwordHash(password, expected.split(':')[0])
    requireValue(
      timingSafeEqual(Buffer.from(expected), Buffer.from(actual)) && account,
      401,
      'Invalid name or password',
    )
    return { id: account.member_id, token: await newSession(db, account.member_id) }
  })
  if (signup) signal(id)
  else attempts.delete('login:' + login)
  setCookie(res, token)
  send(res, signup ? 201 : 200, { id })
}

async function session(db, hash) {
  if (!hash) return undefined
  const {
    rows: [member],
  } = await db.query(
    `select m.id,m.status,m.role,s.expires from private.sessions s
     join public.members m on m.id=s.member_id where s.token_hash=$1 and s.expires>now()`,
    [hash],
  )
  return member
}

async function changePassword(req, me, hash) {
  const { target = me.id, password } = await json(req)
  checkPassword(password)
  requireValue(typeof target === 'string' && uuid.test(target))
  requireValue(target === me.id || me.role === 'admin', 403, 'Admin required')
  const passwordDigest = await passwordHash(password)
  await transaction(async (db) => {
    const actor = await session(db, hash)
    requireValue(
      actor?.status === 'active' && (target === me.id || actor.role === 'admin'),
      403,
      'Access denied',
    )
    const { rowCount } = await db.query('update private.credentials set password=$1 where member_id=$2', [
      passwordDigest,
      target,
    ])
    requireValue(rowCount, 404, 'Member not found')
    await db.query('delete from private.sessions where member_id=$1 and token_hash<>$2', [target, hash])
  })
  for (const sub of subscriptions) if (sub.id === target && sub.hash !== hash) sub.res.end()
}

function stream(res, me, hash) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
  res.write(': connected\n\n')
  const sub = { ...me, hash, res }
  subscriptions.add(sub)
  const timer = setInterval(() => {
    if (Date.now() >= sub.expires.getTime() || !res.write(': heartbeat\n\n')) res.end()
  }, 20000)
  res.once('close', () => {
    clearInterval(timer)
    subscriptions.delete(sub)
  })
}

function signal(target, status) {
  for (const sub of subscriptions) {
    const isTarget = sub.id === target
    if (sub.status === 'active' || isTarget) {
      if (!sub.res.write('event: change\ndata: sync\n\n')) sub.res.end()
    }
    if (isTarget && status) sub.status = status
  }
}

async function workspace(req, db, me, path, url) {
  const method = req.method
  const match = /^\/(records|history|members|photos)\/([^/]+)$/.exec(path)
  const [, resource, id] = match ?? []
  if (id) requireValue(uuid.test(id))
  if (method === 'GET' && path === '/sync') {
    const after = url.searchParams.get('after') || '0'
    requireValue(/^\d{1,19}$/.test(after) && BigInt(after) <= 9223372036854775807n)
    const { rows: members } = await db.query(
      'select id,name,role,status,avatar from public.members order by name',
    )
    const { rows } = await db.query(
      `select ${recordFields},change_id from public.records where change_id>$1 order by change_id limit 501`,
      [after],
    )
    const more = rows.length > 500
    if (more) rows.pop()
    const cursor = rows.at(-1)?.change_id ?? after
    return { value: { members, cursor, more, rows: rows.map(({ change_id, ...row }) => row) } }
  }
  requireValue(me.status === 'active', 403, 'Active membership required')
  if (method === 'GET' && resource === 'history') {
    const { rows } = await db.query(
      'select version,editor,updated,data from public.revisions where record_id=$1 order by version desc',
      [id],
    )
    return { value: rows }
  }
  if (method === 'POST' && path === '/records') {
    const { kind, data } = await json(req, 220000)
    const {
      rows: [row],
    } = await db.query(`insert into public.records(kind,data) values ($1,$2) returning ${recordFields}`, [
      kind,
      data,
    ])
    return { value: row, status: 201, changed: true }
  }
  if (method === 'PATCH' && resource === 'records') {
    const { data, deleted, version } = await json(req, 220000)
    requireValue(
      Number.isInteger(version) && version > 0 && version <= 2147483647 && typeof deleted === 'boolean',
    )
    const {
      rows: [row],
    } = await db.query(
      `update public.records set data=$1,deleted=$2 where id=$3 and version=$4 returning ${recordFields}`,
      [data, deleted, id, version],
    )
    if (!row) throw new HttpError(409, 'Record changed or cannot be edited', 'conflict')
    return { value: row, changed: true }
  }
  if (method === 'PATCH' && path === '/avatar') {
    const { avatar } = await json(req, 91000)
    requireValue(
      avatar === null ||
        (typeof avatar === 'string' && /^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(avatar)),
    )
    const { rowCount } = await db.query('update public.members set avatar=$1 where id=$2', [avatar, me.id])
    requireValue(rowCount, 403, 'Access denied')
    return { status: 204, changed: true }
  }
  if (method === 'PATCH' && resource === 'members') {
    requireValue(me.role === 'admin' && id !== me.id, 403, 'Admin required')
    const { role, status } = await json(req)
    requireValue(
      (role || status) &&
        (role === undefined || roles.includes(role)) &&
        (status === undefined || statuses.includes(status)),
    )
    const { rowCount } = await db.query(
      'update public.members set role=coalesce($1,role),status=coalesce($2,status) where id=$3',
      [role, status, id],
    )
    requireValue(rowCount, 404, 'Member not found')
    return { status: 204, changed: true, member: id, memberStatus: status }
  }
  if (resource === 'photos' && method === 'PUT') {
    requireValue(req.headers['content-type'] === 'image/jpeg', 415, 'Expected JPEG')
    const jpeg = await body(req, 512 * 1024)
    requireValue(
      jpeg.length >= 4 && jpeg[0] === 255 && jpeg[1] === 216 && jpeg.at(-2) === 255 && jpeg.at(-1) === 217,
      400,
      'Invalid JPEG',
    )
    await db.query('insert into public.photos(id,jpeg) values ($1,$2)', [id, jpeg])
    return { status: 204 }
  }
  if (resource === 'photos' && method === 'GET') {
    const {
      rows: [photo],
    } = await db.query('select jpeg from public.photos where id=$1', [id])
    requireValue(photo, 404, 'Photo not found')
    return { jpeg: photo.jpeg }
  }
  throw new HttpError(404, 'Not found')
}

const server = createServer({ requestTimeout: 30000, headersTimeout: 10000 }, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  try {
    const url = new URL(req.url, 'http://localhost')
    const method = req.method
    if (method === 'GET' && url.pathname === '/healthz') {
      await pool.query('select 1 from public.schema_migrations limit 1')
      return send(res, 200, { ok: true })
    }
    if (proxyDigest) {
      requireValue(
        timingSafeEqual(proxyDigest, Buffer.from(digest(req.headers['x-imagine-proxy-key'] || ''))),
        403,
        'Access denied',
      )
    }
    requireValue(url.pathname.startsWith(prefix + '/'), 404, 'Not found')
    if (method !== 'GET') requireValue(req.headers['x-imagine-request'] === '1', 403, 'Access denied')
    const path = url.pathname.slice(prefix.length)
    if (method === 'POST' && (path === '/signup' || path === '/login')) {
      return await authenticate(req, res, path === '/signup')
    }
    const hash = hashOfCookie(req)
    if (method === 'POST' && path === '/logout') {
      await pool.query('delete from private.sessions where token_hash=$1', [hash])
      for (const sub of subscriptions) if (sub.hash === hash) sub.res.end()
      setCookie(res, '')
      return send(res, 204)
    }
    if (method === 'GET' && path === '/session') {
      const me = await session(pool, hash)
      return send(res, 200, { id: me?.id ?? null })
    }
    requireValue(hash, 401, 'Sign in again')
    if (method === 'GET' && path === '/events') {
      const me = await session(pool, hash)
      requireValue(me, 401, 'Sign in again')
      return stream(res, me, hash)
    }
    if (method === 'PUT' && path === '/password') {
      const me = await session(pool, hash)
      requireValue(me, 401, 'Sign in again')
      requireValue(me.status === 'active', 403, 'Active membership required')
      await changePassword(req, me, hash)
      return send(res, 204)
    }
    const result = await transaction(
      async (db) => {
        const actor = await session(db, hash)
        requireValue(actor, 401, 'Sign in again')
        await asMember(db, actor.id)
        return workspace(req, db, actor, path, url)
      },
      { readOnly: method === 'GET' },
    )
    if (result.changed) signal(result.member, result.memberStatus)
    if (result.jpeg) {
      res.setHeader('Content-Type', 'image/jpeg')
      return res.end(result.jpeg)
    }
    send(res, result.status ?? 200, result.value)
  } catch (error) {
    if (error instanceof HttpError)
      return send(res, error.status, { message: error.message, code: error.code })
    if (error.code === '23505')
      return send(res, 409, {
        message: 'An entry with that name or identity already exists',
        code: error.code,
      })
    if (error.code === '42501' || error.code === 'P0001') return send(res, 403, { message: 'Access denied' })
    if (/^(22|23)/.test(error.code ?? '')) return send(res, 400, { message: 'Invalid data' })
    console.error('Request failed:', error.code || error.name)
    send(res, 500, { message: 'Workspace unavailable' })
  }
})

setInterval(() => {
  void pool
    .query('delete from private.sessions where expires<=now()')
    .catch((error) => console.error('Session cleanup:', error.code))
}, 3600000).unref()

server.listen(Number(process.env.IMAGINE_PORT || 17826), '127.0.0.1')
