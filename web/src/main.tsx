import './lib/zodConfig.ts'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App } from './App.tsx'
import { TooltipProvider } from './components/ui/overlay.tsx'
import { connect } from './lib/store.ts'
import './styles.css'

const client = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } })
connect()
createRoot(document.getElementById('root')!).render(
  <StrictMode><QueryClientProvider client={client}><TooltipProvider delayDuration={350}><BrowserRouter><App /></BrowserRouter></TooltipProvider></QueryClientProvider></StrictMode>
)
