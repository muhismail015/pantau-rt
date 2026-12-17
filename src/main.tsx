import { lazy, StrictMode, Suspense, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import './index.css'
import NotFound from './pages/NotFound'

// Halaman dimuat terpisah: Leaflet hanya diunduh saat membuka Peta.
const Landing = lazy(() => import('./pages/Landing'))
const AppShell = lazy(() => import('./pages/app/AppShell'))
const Ringkasan = lazy(() => import('./pages/app/Ringkasan'))
const Live = lazy(() => import('./pages/app/Live'))
const Peta = lazy(() => import('./pages/app/Peta'))
const Playback = lazy(() => import('./pages/app/Playback'))
const Kelola = lazy(() => import('./pages/app/Kelola'))

const page = (node: ReactNode) => <Suspense fallback={null}>{node}</Suspense>

const router = createBrowserRouter([
  { path: '/', element: page(<Landing />) },
  {
    path: '/app',
    element: page(<AppShell />),
    children: [
      { index: true, element: page(<Ringkasan />) },
      { path: 'peta', element: page(<Peta />) },
      { path: 'live', element: page(<Live />) },
      { path: 'playback', element: page(<Playback />) },
      { path: 'kelola', element: page(<Kelola />) },
    ],
  },
  { path: '*', element: <NotFound /> },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
