import { lazy, Suspense, useState, useEffect, useRef, type CSSProperties } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation, Navigate } from 'react-router-dom'
import {
  House,
  NotebookText,
  ListChecks,
  Timer,
  Route as RouteIcon,
  ScanLine,
  Trophy,
  Settings2,
  Bell,
  Keyboard,
  Menu,
  Plus,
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
import { Avatar, PanelClosing, useTabIndicator } from './ui'
import { CommandPalette } from './commands'

const Auto = lazy(() => import('./auto').then(({ Auto }) => ({ default: Auto })))

function Shell() {
  const { t } = useI(),
    { open, close, finishClose, me, admin, panels, error, sync } = useApp(),
    { tasks, requests, notes } = useReminders()
  const { pathname } = useLocation(),
    [menu, show] = useState(false)
  const paletteLabel = t('Command palette', '命令面板')
  const appleKeyboard = /Mac|iPhone|iPad/.test(navigator.platform)
  const shortcut = appleKeyboard ? '⌘ K' : 'Ctrl K'
  const nav = [
    { path: '/', icon: House, label: t('Home', '首页'), view: Home },
    { path: '/engineering', icon: NotebookText, label: t('Engineering', '工程日志'), view: Engineering },
    { path: '/tasks', icon: ListChecks, label: t('Tasks & Notes', '任务与备忘'), view: Tasks },
    { path: '/practice', icon: Timer, label: t('Practice', '训练'), view: Practice },
    { path: '/auto', icon: RouteIcon, label: t('Auto', '自动路线'), view: Auto },
    { path: '/scouting', icon: ScanLine, label: t('Scouting', '侦察'), view: Scouting },
    { path: '/competitions', icon: Trophy, label: t('Competitions', '赛事'), view: Competitions },
  ]
  const { ref: topNav, marker } = useTabIndicator<HTMLElement>(pathname, nav.length)
  const page = nav.find((n) => n.path === pathname)
  const links = nav.map(({ path, icon: Icon, label }) => (
    <NavLink key={path} to={path} onClick={() => show(false)}>
      <Icon />
      {label}
    </NavLink>
  ))
  useEffect(() => {
    document.title = (page?.label || 'Imagine') + ' | Imagine Platform'
    window.scrollTo(0, 0)
    show(false)
  }, [page?.label])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') show(false)
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        !e.isComposing &&
        e.key.toLowerCase() === 'k'
      ) {
        e.preventDefault()
        if (e.repeat) return
        const topPanel = panels.at(-1)
        if (!topPanel) {
          show(false)
          open({ kind: 'commands' })
        } else if (topPanel.kind === 'commands' && !topPanel.closing) {
          close()
        }
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [close, open, panels])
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
          <div>
            Imagine Platform<small>19682 Imagineers</small>
          </div>
          <button
            className="icon mobile"
            aria-label={t('Close menu', '关闭菜单')}
            onClick={() => show(false)}
          >
            <X />
          </button>
        </div>
        <nav>{links}</nav>
        <div className="spacer" />
        {isDemo && <div className="demo">{t('Local demo', '本地演示')}</div>}
        <button
          onClick={() => {
            show(false)
            open({ kind: 'settings' })
          }}
        >
          <Settings2 />
          {t('Settings', '设置')}
        </button>
        <div className="account">
          <Avatar name={me.name} id={me.id} />
          <div>
            {me.name}
            <small>{admin ? t('Admin', '管理员') : t('Member', '成员')}</small>
          </div>
        </div>
      </aside>
      <main className="shell">
        <div className="top">
          <div className="topInner">
            <Link className="team" to="/">
              Imagine Platform
            </Link>
            <nav ref={topNav}>
              {marker}
              {links}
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
            <strong className="mobileBrand">Imagine Platform</strong>
            <div className="spacer" />
            {isDemo && <span className="previewBadge">{t('Demo', '演示')}</span>}
            <button
              className="palette-trigger"
              aria-label={paletteLabel}
              aria-haspopup="dialog"
              aria-keyshortcuts={appleKeyboard ? 'Meta+K' : 'Control+K'}
              onClick={() => open({ kind: 'commands' })}
              title={paletteLabel + ' (' + shortcut + ')'}
            >
              <Keyboard aria-hidden="true" />
              <kbd aria-hidden="true">{shortcut}</kbd>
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
              <Route
                path={path}
                key={path}
                element={
                  <Suspense fallback={null}>
                    <View />
                  </Suspense>
                }
              />
            ))}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </main>
      {panels.map((p) => {
        let content
        switch (p.kind) {
          case 'commands':
            content = <CommandPalette pages={nav} />
            break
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
            content = <Utility kind={p.kind} />
            break
          default:
            content = <Editor spec={p} />
        }
        return (
          <PanelClosing.Provider
            key={p.panelId}
            value={{
              closing: p.closing,
              onAnimationEnd: (event) => {
                if (p.closing && event.target === event.currentTarget && event.animationName === 'dialog-out')
                  finishClose(p.panelId)
              },
            }}
          >
            {content}
          </PanelClosing.Provider>
        )
      })}
    </>
  )
}
function App() {
  const c = useConnection()
  const loginCard = useRef<DOMRect | null>(null)
  if (missingConfig) return <div className="login">Workspace configuration is missing.</div>
  if (!c.ready || !c.me || c.me.status !== 'active')
    return (
      <Auth
        c={c}
        onCard={(rect) => {
          loginCard.current = rect
        }}
      />
    )
  const rect = loginCard.current
  const reveal = rect
    ? ({
        '--login-top': Math.max(0, rect.top) + 'px',
        '--login-left': Math.max(0, rect.left) + 'px',
        '--login-right': Math.max(0, window.innerWidth - rect.right) + 'px',
        '--login-bottom': rect.bottom + 'px',
      } as CSSProperties)
    : undefined
  return (
    <Workspace connection={c} key={c.me.id}>
      <div className={reveal ? 'workspace-reveal' : undefined} style={reveal}>
        <Shell />
      </div>
    </Workspace>
  )
}
// Some browsers give programmatically focused dialog controls a visible ring after a tap.
document.addEventListener(
  'pointerdown',
  () => {
    document.documentElement.dataset.inputMode = 'pointer'
  },
  true,
)
document.addEventListener(
  'keydown',
  (event) => {
    if (!['Shift', 'Control', 'Alt', 'Meta'].includes(event.key))
      document.documentElement.dataset.inputMode = 'keyboard'
  },
  true,
)

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <Preferences>
      <App />
    </Preferences>
  </BrowserRouter>,
)
