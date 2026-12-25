import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'

test('Postgres membership, permissions, private photos and record versions', async () => {
  const db = new PGlite()
  try {
    for (const file of readdirSync('backend/migrations').sort()) {
      if (file.endsWith('.sql')) await db.exec(readFileSync('backend/migrations/' + file, 'utf8'))
    }
    const ids = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()]
    for (const [i, id] of ids.entries())
      await db.query('insert into members(id,name) values ($1,$2)', [id, 'Person' + i])
    const user = async (i) => {
      await db.query("select set_config('imagine.member_id',$1,false)", [ids[i]])
      await db.exec('set role imagine_app')
    }
    const rows = async (sql) => (await db.query(sql)).rows
    await db.query("update members set role='admin',status='active' where id=$1", [ids[0]])
    await user(0)
    await db.exec(
      "insert into records(kind,data) values('log','{\"title\":\"Test\"}'),('note','{\"pinned\":true}')",
    )
    const upload = (size) =>
      db.query('insert into photos(id,jpeg) values ($1,$2)', [crypto.randomUUID(), Buffer.alloc(size)])
    await upload(512 * 1024)
    await assert.rejects(upload(512 * 1024 + 1), { code: '23514' })
    await user(1)
    assert.equal((await rows('select * from members'))[0].role, 'member')
    for (const table of ['photos', 'records']) assert.equal((await rows('select * from ' + table)).length, 0)
    assert.equal((await rows("update members set role='admin',status='active' returning id")).length, 0)
    await assert.rejects(rows("insert into records(kind,data) values('note','{}')"))
    await user(0)
    await db.query("update members set status='active' where id=$1", [ids[1]])
    await user(1)
    assert.equal((await rows('select * from photos')).length, 1)
    assert.equal(
      (await rows("update members set avatar='data:image/webp;base64,dGVzdA==' returning id")).length,
      1,
    )
    await assert.rejects(rows("update members set role='admin' where id=private.member_id()"))
    await assert.rejects(
      rows("update members set avatar='data:image/png;base64,dGVzdA==' where id=private.member_id()"),
    )
    await user(0)
    await assert.rejects(
      db.query("update members set avatar='data:image/webp;base64,b3RoZXI=' where id=$1", [ids[1]]),
    )
    await user(1)
    await assert.rejects(
      db.query("insert into photos(id,owner,jpeg) values ($1,$2,decode('ffd8ffd9','hex'))", [
        crypto.randomUUID(),
        ids[0],
      ]),
    )
    assert.equal((await rows("update records set data='{}' where kind='log' returning id")).length, 0)
    await assert.rejects(rows("insert into records(kind,data) values('note','{\"pinned\":true}')"))
    await assert.rejects(rows("update records set data='{}' where kind='note'"))
    const before = (await rows("select change_id from records where kind='note'"))[0].change_id
    const change =
      'update records set data=\'{"pinned":true,"title":"revision"}\' where kind=\'note\' and version=1 returning version,change_id'
    const [updated] = await rows(change)
    assert.equal(updated.version, 2)
    assert.ok(updated.change_id > before)
    assert.equal((await rows(change)).length, 0)
    await assert.rejects(rows('select * from revisions'), { code: '42501' })
    await db.exec('reset role')
    assert.equal((await rows('select count(*)::int as count from revisions'))[0].count, 0)
    await user(0)
    await db.query("update members set status='disabled' where id=$1", [ids[1]])
    await user(1)
    assert.equal((await rows('select * from records')).length, 0)
    assert.equal((await rows('select * from photos')).length, 0)
    await assert.rejects(rows('select * from private.credentials'))
  } finally {
    await db.close()
  }
})
