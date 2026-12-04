import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// After a deploy, an already-open tab can request a page chunk that no longer
// exists; reload to pick up the new build instead of showing an error.
window.addEventListener('vite:preloadError', () => window.location.reload())

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
