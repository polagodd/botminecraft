import { MotionConfig } from 'framer-motion'
import { Activity, Boxes, LayoutGrid, LoaderCircle, Menu as MenuIcon, PanelLeft, Plus, Server, Settings, SwatchBook, TriangleAlert, Unplug } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { Toaster } from 'sonner'
import { BotHead, StatusDot, useBotMenu } from './components/bot.tsx'
import { CreateBotDialog } from './components/BotForm.tsx'
import { Button } from './components/ui/button.tsx'
import { ConfirmHost, ContextMenu, Tooltip } from './components/ui/overlay.tsx'
import type { BotView } from '../../shared/types.ts'
import { saveSettings, useBotList, useStore } from './lib/store.ts'
import { cn } from './lib/utils.ts'

const Dashboard = lazy(() => import('./pages/Dashboard.tsx'))
const BotPage = lazy(() => import('./pages/BotPage.tsx'))
const Control = lazy(() => import('./pages/Control.tsx'))
const Servers = lazy(() => import('./pages/Servers.tsx'))
const Presets = lazy(() => import('./pages/Presets.tsx'))
const ActivityPage = lazy(() => import('./pages/Activity.tsx'))
const SettingsPage = lazy(() => import('./pages/Settings.tsx'))

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutGrid }, { to: '/control', label: 'All bots', icon: Boxes }, { to: '/servers', label: 'Servers', icon: Server }, { to: '/presets', label: 'Presets', icon: SwatchBook },
  { to: '/activity', label: 'Activity', icon: Activity }, { to: '/settings', label: 'Settings', icon: Settings }
]
const link = (collapsed: boolean) => ({ isActive }: { isActive: boolean }) => cn('flex h-9 items-center gap-2.5 rounded-md px-2.5 text-soft transition-colors hover:bg-hover hover:text-ink', isActive && 'bg-hover text-ink', collapsed && 'justify-center px-0')

function SidebarBot ({ bot, collapsed }: { bot: BotView; collapsed: boolean }) {
  const row = (
    <NavLink to={`/bots/${bot.id}`} aria-label={bot.name} className={link(collapsed)}>
      <span className='relative'><BotHead bot={bot} size={20} /><StatusDot status={bot.live.status} className='absolute -right-1 -bottom-1 box-content border-2 border-panel' /></span>
      {!collapsed && <span className='truncate'>{bot.name}</span>}
    </NavLink>
  )
  return <ContextMenu items={useBotMenu(bot)}><div>{collapsed ? <Tooltip side='right' text={bot.name}>{row}</Tooltip> : row}</div></ContextMenu>
}

function Sidebar ({ collapsed, onCreate, mobile }: { collapsed: boolean; onCreate: () => void; mobile?: boolean }) {
  const bots = useBotList()
  return (
    <aside className={cn('flex h-full shrink-0 flex-col border-r bg-panel transition-[width]', collapsed ? 'w-14' : 'w-58')}>
      <div className={cn('flex h-14 items-center gap-2.5 px-3', collapsed && 'justify-center px-0')}>
        {!collapsed && <Link to='/' className='flex min-w-0 flex-1 items-center gap-2.5 font-semibold tracking-tight'><img src='/icon.svg' alt='' className='pixelated size-6' />Bot Manager</Link>}
        {!mobile && <Button variant='ghost' size='icon' aria-label={collapsed ? 'Expandir barra lateral' : 'Contraer barra lateral'} onClick={() => saveSettings({ sidebarCollapsed: !collapsed })}><PanelLeft /></Button>}
      </div>
      <nav aria-label='Principal' className='space-y-0.5 px-2'>
        {NAV.map(({ to, label, icon: Icon }) => {
          const a = <NavLink key={to} to={to} end={to === '/'} aria-label={label} className={link(collapsed)}><Icon className='size-4 shrink-0' />{!collapsed && label}</NavLink>
          return collapsed ? <Tooltip key={to} side='right' text={label}>{a}</Tooltip> : a
        })}
      </nav>
      <div className={cn('mt-5 flex items-center justify-between px-4 pb-1', collapsed && 'justify-center px-0')}>
        {!collapsed && <span className='text-[13px] text-faint'>Bots</span>}
        <Tooltip text='Nuevo bot' side='right'><Button variant='ghost' size='icon' className='size-7' aria-label='Nuevo bot' onClick={onCreate}><Plus /></Button></Tooltip>
      </div>
      <nav aria-label='Bots' className='min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-3'>{bots.map(b => <SidebarBot key={b.id} bot={b} collapsed={collapsed} />)}</nav>
    </aside>
  )
}

const Loading = () => <div className='grid h-full min-h-60 place-items-center text-faint'><LoaderCircle className='size-5 animate-spin' aria-label='Cargando' /></div>

export function App () {
  const { ready, outdated, connected, loadError, settings } = useStore()
  const [creating, setCreating] = useState(false)
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => setOpen(false), [pathname])
  if (!ready) return loadError ? <div className='grid h-full place-items-center p-6 text-center'><div><Unplug className='mx-auto mb-3 size-7 text-faint' /><p className='font-medium'>Sin conexión con la aplicación</p><p className='mt-1 text-soft'>{loadError}</p></div></div> : <Loading />
  return (
    <MotionConfig reducedMotion={settings.reduceMotion ? 'always' : 'user'}>
      <div className={cn('flex h-full', settings.reduceMotion && 'reduce-motion')}>
        <div className='max-md:hidden'><Sidebar collapsed={settings.sidebarCollapsed} onCreate={() => setCreating(true)} /></div>
        {open && <div className='fixed inset-0 z-40 animate-fade bg-black/70 md:hidden' onClick={() => setOpen(false)}><div className='h-full w-fit' onClick={e => e.stopPropagation()}><Sidebar mobile collapsed={false} onCreate={() => { setOpen(false); setCreating(true) }} /></div></div>}
        <div className='flex min-w-0 flex-1 flex-col'>
          <div className='flex h-12 items-center gap-2 border-b bg-panel px-2 md:hidden'><Button variant='ghost' size='icon' aria-label='Abrir menú' onClick={() => setOpen(true)}><MenuIcon /></Button><span className='font-semibold'>Bot Manager</span></div>
          {outdated && <p role='alert' className='flex items-center gap-2 border-b border-wait/30 bg-wait/10 px-4 py-2 text-wait'><TriangleAlert className='size-4 shrink-0' />La aplicación se actualizó, pero sigue abierta la versión anterior. Abrí STOP.bat, después START.bat y recargá esta página.</p>}
          {!connected && <p role='alert' className='flex items-center gap-2 border-b border-wait/30 bg-wait/10 px-4 py-2 text-wait'><TriangleAlert className='size-4' />Se perdió el enlace con la aplicación. Los datos en pantalla pueden estar desactualizados; se reintenta automáticamente.</p>}
          <main className='min-h-0 flex-1 overflow-y-auto'>
            <Suspense fallback={<Loading />}>
              <Routes>
                <Route path='/' element={<Dashboard onCreate={() => setCreating(true)} />} />
                <Route path='/bots/:id/:tab?' element={<BotPage />} />
                <Route path='/control/:tab?' element={<Control />} />
                <Route path='/servers' element={<Servers />} />
                <Route path='/presets' element={<Presets />} />
                <Route path='/activity' element={<ActivityPage />} />
                <Route path='/settings' element={<SettingsPage />} />
                <Route path='*' element={<div className='p-10 text-center text-soft'>Esta página no existe. <Link className='text-ink underline' to='/'>Volver al Dashboard</Link></div>} />
              </Routes>
            </Suspense>
          </main>
        </div>
      </div>
      <CreateBotDialog open={creating} onOpenChange={setCreating} />
      <ConfirmHost />
      <Toaster theme='dark' position='bottom-right' toastOptions={{ style: { background: '#151518', border: '1px solid #36363c', color: '#ededef', fontFamily: 'inherit' } }} />
    </MotionConfig>
  )
}
