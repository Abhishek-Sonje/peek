import { createRoot, hydrateRoot } from 'react-dom/client'
import { Analytics } from '@vercel/analytics/react'
import App from './main'

const root = document.getElementById('root')
const page = <><App />{__VERCEL_ANALYTICS__ && <Analytics />}</>

if (root.hasChildNodes()) hydrateRoot(root, page)
else createRoot(root).render(page)
