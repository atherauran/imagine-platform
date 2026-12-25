import { readdir, readFile } from 'node:fs/promises'
import { pool, transaction } from './db.mjs'

const dir = new URL('./migrations/', import.meta.url)
try {
  await transaction(async (db) => {
    await db.query('select pg_advisory_xact_lock(19682, 2)')
    await db.query('create table if not exists public.schema_migrations (name text primary key)')
    const applied = new Set(
      (await db.query('select name from public.schema_migrations')).rows.map((r) => r.name),
    )
    for (const name of (await readdir(dir)).sort()) {
      if (!name.endsWith('.sql') || applied.has(name)) continue
      await db.query(await readFile(new URL(name, dir), 'utf8'))
      await db.query('insert into public.schema_migrations values ($1)', [name])
      console.log('Applied', name)
    }
  })
} finally {
  await pool.end()
}
