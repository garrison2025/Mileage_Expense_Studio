import type { APIRoute } from 'astro';
import { IS_PREVIEW_HOST, SITE_ORIGIN } from '../config/site';

export const GET: APIRoute = () => {
  const body = IS_PREVIEW_HOST
    ? `# Preview deployment - indexing disabled until custom domain is connected.\nUser-agent: *\nDisallow: /\n`
    : `User-agent: *\nAllow: /\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`;

  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
