import { useState, type FormEvent } from 'react'
import { db, useI, useApp, type Connection } from './store'
import { Field, Modal, Avatar, Tabs, labels } from './ui'
import type { Member } from './model'
import { ShieldCheck, LogOut } from 'lucide-react'
export function Auth({ c }: { c: Connection }) {
  const { t, lang, setLang } = useI(),
    [signup, mode] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget),
      name = String(form.get('name')).trim().normalize('NFKC'),
      password = String(form.get('password'))
    if (!name || name.length > 24)
      return setError(t('Enter your name (up to 24 characters).', '请输入姓名，最多24个字符。'))
    setBusy(true)
    setError('')
    try {
      const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(name.toLowerCase()))
      const email =
        Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0'))
          .join('')
          .slice(0, 48) + '@members.imagine.invalid'
      if (signup) {
        const { data, error } = await db!.auth.signUp({ email, password, options: { data: { name } } })
        if (error)
          throw Error(
            t(
              'Could not sign up. Try a different name or check the password.',
              '注册失败，请更换姓名或检查密码。',
            ) +
              ' ' +
              error.message,
          )
        if (!data.session)
          throw Error(t('Disable email confirmation in Supabase.', '请在 Supabase 中关闭邮箱确认。'))
      } else {
        const { error } = await db!.auth.signInWithPassword({ email, password })
        if (error) throw Error(t('Check your name, password and connection.', '请检查姓名、密码和网络。'))
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="login">
      <section className="card stack">
        <div className="row">
          <img src="/icon-192.png" width="40" alt="" />
          <h2>19682 Imagineers</h2>
          <span className="spacer" />
          <button className="link" onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}>
            {t('中文', 'English')}
          </button>
        </div>
        {c.user === undefined || (c.user && !c.ready) ? (
          <>{c.error ? <button onClick={c.sync}>{c.error}</button> : t('Loading workspace…', '正在加载…')}</>
        ) : c.user ? (
          <>
            <h1>
              {c.me?.status === 'pending'
                ? t('Awaiting approval', '等待管理员审核')
                : t('Access disabled', '账号已停用')}
            </h1>
            <p>{c.me?.name}</p>
            <button className="primary" onClick={c.sync}>
              {t('Check status', '刷新状态')}
            </button>
            <button onClick={() => db!.auth.signOut()}>{t('Sign out', '退出登录')}</button>
          </>
        ) : (
          <form className="stack" onSubmit={submit}>
            <h1>{signup ? t('Join the team', '加入团队') : t('Sign in', '登录')}</h1>
            <Field label={t('Name', '姓名')}>
              <input name="name" autoComplete="username" required maxLength={24} />
            </Field>
            <Field label={t('Password', '密码')}>
              <input
                type="password"
                name="password"
                autoComplete={signup ? 'new-password' : 'current-password'}
                minLength={8}
                placeholder={t('At least 8 characters', '至少8个字符')}
                required
              />
            </Field>
            {error && <p className="error">{error}</p>}
            <button className="primary" disabled={busy}>
              {signup ? t('Request access', '提交申请') : t('Sign in', '登录')}
            </button>
            <button
              type="button"
              className="link"
              onClick={() => {
                mode(!signup)
                setError('')
              }}
            >
              {signup ? t('Back to sign in', '返回登录') : t('Create account', '注册账号')}
            </button>
          </form>
        )}
      </section>
    </main>
  )
}
function Password({ member, close }: { member?: Member; close: () => void }) {
  const { t } = useI(),
    [busy, setBusy] = useState(false),
    [error, fail] = useState(''),
    { notify } = useApp()
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = new FormData(e.currentTarget),
      password = String(fields.get('password'))
    if (password !== fields.get('confirm')) return fail(t('Passwords must match.', '两次输入的密码不一致。'))
    setBusy(true)
    try {
      if (member) {
        const token = (await db!.auth.getSession()).data.session?.access_token
        const r = await fetch('/api/reset', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ target: member.id, password }),
        })
        if (!r.ok)
          throw Error(
            t(
              'Reset failed. Check the password and server configuration.',
              '重置失败，请检查密码和服务器配置。',
            ),
          )
      } else {
        const r = await db!.auth.updateUser({ password })
        if (r.error) throw r.error
      }
      close()
      notify(t('Password updated', '密码已更新'))
    } catch (e) {
      fail((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={member ? t('Reset password for ', '重置密码 ') + member.name : t('Change password', '修改密码')}
      onClose={close}
    >
      <form className="stack body" onSubmit={submit}>
        <Field label={t('New password (8+ characters)', '新密码（至少8位）')}>
          <input type="password" required minLength={8} name="password" autoComplete="new-password" />
        </Field>
        <Field label={t('Confirm password', '确认密码')}>
          <input type="password" required minLength={8} name="confirm" autoComplete="new-password" />
        </Field>
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy}>
          {t('Save', '保存')}
        </button>
      </form>
    </Modal>
  )
}
export function Members({ inline = false }: { inline?: boolean }) {
  const { members, sync, me } = useApp(),
    { t } = useI(),
    [err, error] = useState('')
  async function update(m: Member, patch: Partial<Member>) {
    const result = await db!.from('members').update(patch).eq('id', m.id).select().single()
    if (result.error) error(result.error.message)
    else await sync()
  }
  const [target, reset] = useState<Member>()
  if (target) return <Password member={target} close={() => reset(undefined)} />
  const content = (
    <div className={inline ? 'stack member-list' : 'stack body'}>
      {!db && <p>{t('Demo members are read-only.', '演示成员为只读。')}</p>}
      {err && <p>{err}</p>}
      {members.map((m) => (
        <div className="between" key={m.id}>
          <span className="row">
            <Avatar name={m.name} />
            {m.name}
            {m.role === 'admin' && <ShieldCheck />}
          </span>
          {db && m.id !== me.id && (
            <div className="row">
              {m.status !== 'active' ? (
                <button onClick={() => update(m, { status: 'active' })}>
                  {m.status === 'pending' ? t('Approve', '批准') : t('Restore', '恢复')}
                </button>
              ) : (
                <>
                  <button
                    onClick={() => {
                      if (confirm(t('Change admin access?', '确认修改管理员权限？')))
                        void update(m, { role: m.role === 'admin' ? 'member' : 'admin' })
                    }}
                  >
                    {m.role === 'admin' ? t('Demote', '取消管理员') : t('Make admin', '设为管理员')}
                  </button>
                  <button onClick={() => reset(m)}>{t('Reset password', '重置密码')}</button>
                </>
              )}
              {m.status !== 'disabled' && (
                <button
                  onClick={() => {
                    if (confirm(t('Disable this member?', '确认停用？')))
                      void update(m, { status: 'disabled', role: 'member' })
                  }}
                >
                  {t('Disable', '停用')}
                </button>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  )
  return inline ? content : <Modal title={t('Team members', '团队成员')}>{content}</Modal>
}
export function Settings() {
  const { t, lang, setLang, theme, setTheme, accent, setAccent } = useI(),
    { me, admin, setAvatar } = useApp()
  const [password, set] = useState(false),
    [error, fail] = useState(''),
    [showMembers, setShowMembers] = useState(false),
    [uploading, setUploading] = useState(false)
  const { records, save } = useApp()
  const archived = records.filter((r) => r.deleted)
  async function uploadAvatar(file: File) {
    if (!file.type.startsWith('image/') || file.size > 2 * 1024 * 1024) {
      fail(t('Choose an image under 2 MB.', '请选择小于 2 MB 的图片。'))
      return
    }
    setUploading(true)
    fail('')
    try {
      const image = await createImageBitmap(file)
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 160
      const ctx = canvas.getContext('2d')!
      const side = Math.min(image.width, image.height)
      ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 160, 160)
      image.close()
      await setAvatar(canvas.toDataURL('image/webp', 0.8))
    } catch (e) {
      fail((e as Error).message || t('Could not save image.', '无法保存图片。'))
    } finally {
      setUploading(false)
    }
  }
  if (password) return <Password close={() => set(false)} />
  return (
    <Modal title={t('Settings', '设置')}>
      <div className="body stack">
        <div className="row">
          <Avatar name={me.name} />
          <strong>{me.name}</strong>
          {admin ? <ShieldCheck /> : null}
          <label className="avatar-upload btn">
            {uploading ? t('Saving…', '保存中…') : t('Change photo', '更换头像')}
            <input
              type="file"
              accept="image/*"
              disabled={uploading}
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void uploadAvatar(file)
                e.target.value = ''
              }}
            />
          </label>
          {me.avatar && (
            <button type="button" onClick={() => void setAvatar(null).catch((e) => fail(e.message))}>
              {t('Remove', '移除')}
            </button>
          )}
        </div>
        <div className="between">
          {t('Language', '语言')}
          <Tabs
            small
            active={lang}
            items={[
              ['en', 'English'],
              ['zh', '简体中文'],
            ]}
            change={setLang}
          />
        </div>
        <div className="between">
          {t('Theme', '主题')}
          <Tabs
            small
            active={theme}
            items={[
              ['light', t('Light', '浅色')],
              ['dark', t('Dark', '深色')],
            ]}
            change={setTheme}
          />
        </div>
        <div className="between">
          {t('Accent color', '强调色')}
          <div className="row">
            {['blue', 'purple', 'yellow', 'green'].map((a, i) => (
              <button
                aria-label={a}
                title={a}
                className="swatch"
                aria-pressed={accent === a}
                key={a}
                style={{ background: ['#255de2', '#8653d9', '#f8bc21', '#148366'][i] }}
                onClick={() => setAccent(a)}
              />
            ))}
          </div>
        </div>
        {admin && (
          <div className="stack">
            <button type="button" aria-expanded={showMembers} onClick={() => setShowMembers(!showMembers)}>
              {t('Manage members', '管理成员')}
            </button>
            {showMembers && <Members inline />}
          </div>
        )}
        {admin && archived.length > 0 && (
          <details>
            <summary>
              {t('Archive', '归档')} ({archived.length})
            </summary>
            {archived.map((r) => (
              <div className="between" key={r.id}>
                <span>
                  {labels(t)[r.kind]}　
                  {'title' in r.data ? r.data.title : 'team' in r.data ? r.data.team : r.created.slice(0, 10)}
                </span>
                <button
                  onClick={async () => {
                    try {
                      await save(r.kind, r.data, r, false)
                    } catch (e) {
                      fail((e as Error).message)
                    }
                  }}
                >
                  {t('Restore', '恢复')}
                </button>
              </div>
            ))}
            {error && <p>{error}</p>}
          </details>
        )}
        {db ? (
          <>
            <button onClick={() => set(true)}>{t('Change password', '修改密码')}</button>
            <button onClick={() => db!.auth.signOut()}>
              <LogOut />
              {t('Sign out', '退出登录')}
            </button>
          </>
        ) : (
          <p>{t('Demo workspace. Changes stay in this browser.', '演示空间，修改仅保存在当前浏览器。')}</p>
        )}
      </div>
    </Modal>
  )
}
