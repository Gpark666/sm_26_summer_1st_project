import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, MemoryRouter } from 'react-router'
import './styles/index.css'
import { paths } from './router/paths'
import App from './App.tsx'

const isDesktop = window.location.protocol === 'file:'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isDesktop ? (
      <MemoryRouter initialEntries={[paths.live]}>
        <App />
      </MemoryRouter>
    ) : (
      <BrowserRouter>
        <App />
      </BrowserRouter>
    )}
  </StrictMode>,
)
