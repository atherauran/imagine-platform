import { Pool } from 'pg'

export const pool = new Pool({ max: 10, statement_timeout: 10000 })
pool.on('error', (error) => console.error('Idle database connection:', error.message))

export async function transaction(run, { readOnly = false } = {}) {
  const db = await pool.connect()
  try {
    await db.query(readOnly ? 'begin isolation level repeatable read read only' : 'begin')
    const result = await run(db)
    await db.query('commit')
    return result
  } catch (error) {
    await db.query('rollback')
    throw error
  } finally {
    db.release()
  }
}

export async function asMember(db, id) {
  await db.query("select set_config('imagine.member_id', $1, true)", [id])
  await db.query('set local role imagine_app')
}
