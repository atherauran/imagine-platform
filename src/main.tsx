import { useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation, Navigate } from 'react-router-dom'
import {
  House,
  NotebookText,
  ListChecks,
  Timer,
  ScanLine,
  Trophy,
  Settings2,
  Users,
  Bell,
  Search,
  Menu,
  Plus,
  ChevronsUpDown,
  X,
} from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import '@fontsource-variable/space-grotesk'
import '@fontsource/kalam/latin-700.css'
import './styles.css'
import { Preferences, Workspace, useConnection, useApp, useI, isDemo, missingConfig } from './store'
import { Auth, Settings, Members } from './auth'
import { Home, Utility, useReminders } from './home'
import { Engineering, Tasks } from './work'
import { Practice, Clock } from './practice'
import { Scouting } from './scouting'
import { Competitions } from './competitions'
import { Editor } from './editor'
import { Avatar, PanelClosing } from './ui'

function Shell() {
  const { t } = useI(),
    { open, me, admin, panels, message, error, sync } = useApp(),
    { tasks, requests, notes } = useReminders()
  const { pathname } = useLocation(),
    [menu, show] = useState(false)
  const nav = [
    { path: '/', icon: House, label: t('Home', '首页'), view: Home },
    { path: '/engineering', icon: NotebookText, label: t('Engineering', '工程日志'), view: Engineering },
    { path: '/tasks', icon: ListChecks, label: t('Tasks & Notes', '任务与备忘'), view: Tasks },
    { path: '/practice', icon: Timer, label: t('Practice', '训练'), view: Practice },
    { path: '/scouting', icon: ScanLine, label: t('Scouting', '侦察'), view: Scouting },
    { path: '/competitions', icon: Trophy, label: t('Competitions', '赛事'), view: Competitions },
  ]
  const page = nav.find((n) => n.path === pathname)
  useEffect(() => {
    document.title = (page?.label || 'Imagine') + ' | Imagine Platform'
    window.scrollTo(0, 0)
    show(false)
  }, [page?.label])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') show(false)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!panels.length) open({ kind: 'search' })
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [panels])
  return (
    <>
      <button
        className={'scrim' + (menu ? ' visible' : '')}
        aria-label={t('Close', '关闭')}
        onClick={() => show(false)}
        inert={!menu}
      />
      <aside className={menu ? 'visible' : ''} inert={!menu}>
        <div className="brand">
          <img src="/icon-192.png" width="39" height="39" alt="" />
          <div>
            Imagine Platform<small>19682 Imagineers</small>
          </div>
          <button className="icon mobile" onClick={() => show(false)}>
            <X />
          </button>
        </div>
        <nav>
          {nav.map(({ path, icon: Icon, label }) => (
            <NavLink key={path} to={path} onClick={() => show(false)}>
              <Icon />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="spacer" />
        {isDemo && <div className="demo">{t('Local demo', '本地演示')}</div>}
        {admin && (
          <button
            onClick={() => {
              show(false)
              open({ kind: 'members' })
            }}
          >
            <Users />
            {t('Members', '团队成员')}
            {requests > 0 && <span className="count">{requests}</span>}
          </button>
        )}
        <button
          onClick={() => {
            show(false)
            open({ kind: 'settings' })
          }}
        >
          <Settings2 />
          {t('Settings', '设置')}
        </button>
        <button
          className="account"
          onClick={() => {
            show(false)
            open({ kind: 'settings' })
          }}
        >
          <Avatar name={me.name} id={me.id} />
          <div>
            {me.name}
            <small>{admin ? t('Admin', '管理员') : t('Member', '成员')}</small>
          </div>
          <ChevronsUpDown />
        </button>
      </aside>
      <main className="shell">
        <div className="top">
          <div className="topInner">
            <Link className="team" to="/">
              <img src="/icon-192.png" alt="19682" width="41" height="41" />
              Imagine Platform
            </Link>
            <nav>
              {nav.map(({ path, icon: Icon, label }) => (
                <NavLink key={path} to={path}>
                  <Icon />
                  {label}
                </NavLink>
              ))}
            </nav>
            <button
              className="icon mobile"
              aria-label={t('Menu', '菜单')}
              aria-expanded={menu}
              onClick={() => show(true)}
            >
              <Menu />
            </button>
            <strong>{page?.label}</strong>
            <strong className="mobileBrand">
              <img src="/icon-64.png" width="28" height="28" alt="" />
              Imagine Platform
            </strong>
            <div className="spacer" />
            {isDemo && <span className="previewBadge">{t('Demo', '演示')}</span>}
            <button
              className="search"
              aria-label={t('Search workspace', '搜索工作区')}
              onClick={() => open({ kind: 'search' })}
              title={t('Search workspace', '搜索工作区')}
            >
              <Search />
              <span>{t('Search workspace', '搜索工作区')}</span>
              <kbd>{navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'} K</kbd>
            </button>
            <button
              className="icon bell"
              aria-label={t('Reminders', '提醒')}
              onClick={() => open({ kind: 'inbox' })}
            >
              <Bell />
              {tasks.length + requests + notes.length > 0 && <i />}
            </button>
            <button
              className="primary new"
              aria-label={t('Create', '新建')}
              onClick={() => open({ kind: 'new' })}
            >
              <Plus />
              <span>{t('New', '新建')}</span>
            </button>
            <button
              className="profile"
              onClick={() => open({ kind: 'settings' })}
              title={t('Settings', '设置')}
            >
              <Avatar name={me.name} id={me.id} />
            </button>
          </div>
        </div>
        <div className="content">
          {error && (
            <button className="error" onClick={sync}>
              {error}
            </button>
          )}
          <Routes>
            {nav.map(({ path, view: View }) => (
              <Route path={path} key={path} element={<View />} />
            ))}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </main>
      {panels.map((p) => {
        let content
        switch (p.kind) {
          case 'timer':
            content = <Clock />
            break
          case 'settings':
            content = <Settings />
            break
          case 'members':
            content = <Members />
            break
          case 'inbox':
          case 'new':
          case 'search':
            content = <Utility kind={p.kind} />
            break
          default:
            content = <Editor spec={p} />
        }
        return (
          <PanelClosing.Provider key={p.panelId} value={p.closing}>
            {content}
          </PanelClosing.Provider>
        )
      })}
      {message && (
        <div role="status" className="toast">
          {message}
        </div>
      )}
    </>
  )
}
function App() {
  const c = useConnection()
  if (missingConfig) return <div className="login">Configure Supabase before publishing.</div>
  if (!c.ready || !c.me || c.me.status !== 'active') return <Auth c={c} />
  return (
    <Workspace connection={c} key={c.me.id}>
      <Shell />
    </Workspace>
  )
}
createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <Preferences>
      <App />
    </Preferences>
  </BrowserRouter>,
)
