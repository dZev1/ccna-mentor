import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { registerSW } from 'virtual:pwa-register'
import { App } from './App.tsx'
import { I18nProvider } from './i18n/index.ts'
import './index.css'

const container = document.getElementById('root')

if (container === null) {
  throw new Error('Root element #root not found')
}

createRoot(container).render(
  <StrictMode>
    <I18nProvider>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </I18nProvider>
  </StrictMode>,
)

// Keeps the precache fresh so the next launch works offline.
registerSW({ immediate: true })
