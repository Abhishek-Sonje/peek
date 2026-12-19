import { readFile, writeFile } from 'node:fs/promises'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { createServer } from 'vite'

const siteOrigin = (value) => {
  if (!value) return undefined
  const url = new URL(value.includes('://') ? value : 'https://' + value)
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('PEEK_SITE_URL must be an HTTPS site origin without a path.')
  }
  return url.origin
}

const canonicalOrigin = siteOrigin(process.env.PEEK_SITE_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL)
const socialOrigin = canonicalOrigin ?? siteOrigin(process.env.VERCEL_URL)
const indexable = Boolean(canonicalOrigin) && (!process.env.VERCEL_ENV || process.env.VERCEL_ENV === 'production')
const canonical = canonicalOrigin && canonicalOrigin + '/'
const out = new URL('./dist/', import.meta.url)

const vite = await createServer({
  mode: 'production',
  server: { middlewareMode: true, watch: null, ws: false },
  appType: 'custom',
})
try {
  const { default: App } = await vite.ssrLoadModule('/main.jsx')
  const markup = renderToString(createElement(App))
  const app = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Peek',
    description: 'An offline English teleprompter for Windows that follows your voice and keeps your script below the camera.',
    applicationCategory: 'MultimediaApplication',
    operatingSystem: 'Windows 11 x64',
    inLanguage: 'en',
    ...(canonical && { url: canonical, image: canonical + 'share.png' }),
  }
  const metadata = [
    !indexable && '<meta name="robots" content="noindex, follow" />',
    canonical && '<link rel="canonical" href="' + canonical + '" />',
    canonical && '<meta property="og:url" content="' + canonical + '" />',
    '<script type="application/ld+json">' + JSON.stringify(app).replaceAll('<', '\\u003c') + '</script>',
  ].filter(Boolean).join('\n    ')

  const entrypoint = new URL('index.html', out)
  let html = await readFile(entrypoint, 'utf8')
  if (!html.includes('<!-- deploy-metadata -->') || !html.includes('<div id="root"></div>')) {
    throw new Error('The built landing page is missing its metadata or app placeholder.')
  }
  html = html.replace('<!-- deploy-metadata -->', () => metadata)
    .replace('<div id="root"></div>', () => '<div id="root">' + markup + '</div>')
  if (socialOrigin) html = html.replace('content="./share.png"', 'content="' + socialOrigin + '/share.png"')
  await writeFile(entrypoint, html)

  const sitemap = indexable ? 'Sitemap: ' + canonical + 'sitemap.xml\n' : ''
  await writeFile(new URL('robots.txt', out), 'User-agent: *\nAllow: /\n' + sitemap)
  if (indexable) {
    await writeFile(new URL('sitemap.xml', out),
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>' + canonical + '</loc></url></urlset>\n')
  }
} finally {
  await vite.close()
}
