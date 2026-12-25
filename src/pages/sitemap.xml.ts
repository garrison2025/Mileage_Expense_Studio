import type { APIRoute } from 'astro';
import { SITE_ORIGIN } from '../config/site';

const BASE = SITE_ORIGIN;
const INDEXABLE_ROUTES = [
  '/',
  '/irs-mileage-log-template/',
  '/mileage-reimbursement-form/',
  '/business-expense-tracker/',
  '/irs-mileage-rate/',
  '/petty-cash-log-template/',
  '/california-mileage-reimbursement/',
  '/bookkeeping-price-calculator/',
  '/about/',
  '/contact/',
  '/privacy/',
  '/terms/',
  '/methodology/',
  '/changelog/',
];

export const GET: APIRoute = () => {
  const urls = INDEXABLE_ROUTES.map(
    (route) => `  <url><loc>${BASE}${route}</loc><lastmod>2026-12-25</lastmod></url>`
  ).join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
