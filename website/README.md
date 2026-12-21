# Deploy the Peek website

The Vite project lives in `website/`. For a Git-backed Vercel project, select that folder as the Root Directory. For a CLI deployment, run Vercel from that folder. The build command is `npm run build` and the output directory is `dist`.

## Search and social previews

The build writes the page and FAQ into HTML before JavaScript runs. React hydrates the demo and controls in the browser. The generated page includes a title, description, Open Graph tags and SoftwareApplication JSON-LD.

Vercel's production hostname supplies the canonical URL by default. If Peek uses a custom domain, set the server-side build variable `PEEK_SITE_URL` to its HTTPS origin, such as `https://peek.example`, and redeploy. The production build writes `robots.txt` and `sitemap.xml`. Preview builds set `noindex` and omit the sitemap. Check those files and the absolute social-image URL on the production domain.

## Page views

Enable Web Analytics for the project. The included Vercel client sends page views to the project's private Analytics dashboard. The dashboard's environment filter can show preview or production visits.

The landing page carries beta information while the signed installer is being qualified.
