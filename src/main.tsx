import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import './mobile.css'
import { BRAND } from './lib/brand'

if (import.meta.env.VITE_BRAND_NAME) document.title = BRAND

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
