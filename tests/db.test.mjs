import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
test('Postgres membership, author policies, private photos, note history and optimistic versions', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
 create role authenticated;create role anon;create role service_role bypassrls;
 create schema auth;create schema storage;
 create table auth.users(id uuid primary key,raw_user_meta_data jsonb);
 create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 grant usage on schema auth,storage to authenticated;
 create table storage.buckets(id text,name text,public boolean,file_size_limit int,allowed_mime_types text[]);
 create table storage.objects(name text,bucket_id text);
 alter table storage.objects enable row level security;
 grant insert,select on storage.objects to authenticated;
 create publication supabase_realtime;
 `)
    await db.exec(readFileSync('supabase/migrations/202612240001_workspace.sql', 'utf8'))
    await db.exec(readFileSync('supabase/migrations/202612240002_avatars.sql', 'utf8'))
    const ids = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()]
    for (const [i, id] of ids.entries())
      await db.query('insert into auth.users values ($1,$2)', [id, { name: 'Person' + i, role: 'admin' }])
    const user = async (i) => db.exec("set role authenticated; set test.uid='" + ids[i] + "'")
    const rows = async (sql) => (await db.query(sql)).rows
    await db.query("update members set role='admin',status='active' where id=$1", [ids[0]])
    await user(0)
    await db.exec(
      `insert into records(kind,data) values('log','{"title":"Test"}'),('note','{"pinned":true}');insert into storage.objects values('${ids[0]}/pic','pit-photos')`,
    )
    await user(1)
    assert.equal((await rows('select * from members'))[0].role, 'member')
    for (const t of ['storage.objects', 'records']) assert.equal((await rows('select * from ' + t)).length, 0)
    assert.equal((await rows("update members set role='admin',status='active' returning id")).length, 0)
    await assert.rejects(rows("insert into records(kind,data)values('note','{}')"))
    await user(0)
    await db.query("update members set status='active' where id=$1", [ids[1]])
    await user(1)
    assert.equal((await rows('select * from storage.objects')).length, 1)
    assert.equal(
      (await rows("update members set avatar='data:image/webp;base64,dGVzdA==' returning id")).length,
      1,
    )
    await assert.rejects(rows("update members set role='admin' where id=auth.uid()"))
    await assert.rejects(
      rows("update members set avatar='data:image/png;base64,dGVzdA==' where id=auth.uid()"),
    )
    await user(0)
    await assert.rejects(
      db.query("update members set avatar='data:image/webp;base64,b3RoZXI=' where id=$1", [ids[1]]),
    )
    await user(1)
    await assert.rejects(rows("insert into storage.objects values('someone/pic','pit-photos')"))
    assert.equal((await rows("update records set data='{}' where kind='log' returning id")).length, 0)
    await assert.rejects(rows("insert into records(kind,data) values('note','{\"pinned\":true}')"))
    await assert.rejects(rows("update records set data='{}' where kind='note'"))
    const change =
      'update records set data=\'{"pinned":true,"title":"revision"}\' where kind=\'note\' and version=1 returning version'
    assert.equal((await rows(change))[0].version, 2)
    assert.equal((await rows(change)).length, 0)
    assert.equal((await rows('select * from revisions')).length, 1)
    await user(0)
    await db.query("update members set status='disabled' where id=$1", [ids[1]])
    await user(1)
    assert.equal((await rows('select * from records')).length, 0)
  } finally {
    await db.close()
  }
})
