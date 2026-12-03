import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './ui/ErrorBoundary.tsx'
import { RootFallback } from './ui/ErrorFallbacks.tsx'

const rootEl = document.getElementById('root')
if (!rootEl) {
  throw new Error('Root element #root not found in index.html')
}

createRoot(rootEl).render(
  <StrictMode>
    <ErrorBoundary fallback={(error) => <RootFallback error={error} />}>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
