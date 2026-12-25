import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

// 1. Verify design-lock.json SHA-256 integrity
const lock = JSON.parse(fs.readFileSync('tests/design-lock.json', 'utf8'));
for (const a of lock.artifacts) {
  const actual = crypto.createHash('sha256').update(fs.readFileSync(a.path)).digest('hex');
  if (actual !== a.sha256) throw new Error(`Design lock hash mismatch: ${a.path}`);
}
console.log(`DESIGN-LOCK PASS: ${lock.artifacts.length} hashed artifacts verified.`);

// 2. Verify all 7 static downloads
const downloads = [
  'irs-mileage-log-template.xlsx',
  'irs-mileage-log-printable-blank.pdf',
  'small-business-income-expense-tracker.xlsx',
  'small-business-income-expense-printable.pdf',
  'trip-expense-report-template.xlsx',
  'employee-mileage-reimbursement-form.pdf',
  'employee-mileage-reimbursement-form.xlsx',
  'petty-cash-log-template.pdf',
  'petty-cash-log-template.xlsx',
];
for (const d of downloads) {
  const st = fs.statSync(path.join('dist', 'downloads', d));
  if (st.size < 1000) throw new Error(`Download too small: ${d}`);
  console.log(`DOWNLOAD PASS: ${d} (${st.size} bytes)`);
}

// 2b. Verify PWA manifest, service worker, icons, self-hosted fonts, favicon, llms.txt, and build-info.json
for (const pwaFile of [
  'manifest.webmanifest',
  'sw.js',
  'assets/icon-192.png',
  'assets/icon-512.png',
  'fonts/fraunces-latin-var.woff2',
  'fonts/plus-jakarta-sans-latin-var.woff2',
  'favicon.ico',
  'llms.txt',
  'build-info.json',
]) {
  const st = fs.statSync(path.join('dist', pwaFile));
  if (st.size < 40) throw new Error(`Required static asset missing or too small: ${pwaFile}`);
}
const buildInfo = JSON.parse(fs.readFileSync(path.join('dist', 'build-info.json'), 'utf8'));
if (!/^[0-9a-f]{40}$/i.test(buildInfo.commit || '')) {
  throw new Error(`Invalid commit SHA in dist/build-info.json: ${buildInfo.commit}`);
}
console.log(`PWA, FONTS & GEO PASS: self-hosted woff2, favicon.ico, llms.txt, and build-info.json (${buildInfo.commit.slice(0, 12)}) verified.`);

// 3. Offline SEO & sitemap checks
const sitemap = fs.readFileSync('dist/sitemap.xml', 'utf8');
if (sitemap.includes('/my-logs/') || sitemap.includes('/private/')) {
  throw new Error('noindex route leaked into sitemap.xml');
}
console.log('SITEMAP PASS: noindex routes excluded.');

const routes = [
  ['dist/index.html', '/', false],
  ['dist/irs-mileage-log-template/index.html', '/irs-mileage-log-template/', false],
  ['dist/mileage-reimbursement-form/index.html', '/mileage-reimbursement-form/', false],
  ['dist/business-expense-tracker/index.html', '/business-expense-tracker/', false],
  ['dist/irs-mileage-rate/index.html', '/irs-mileage-rate/', false],
  ['dist/petty-cash-log-template/index.html', '/petty-cash-log-template/', false],
  ['dist/california-mileage-reimbursement/index.html', '/california-mileage-reimbursement/', false],
  ['dist/bookkeeping-price-calculator/index.html', '/bookkeeping-price-calculator/', false],
  ['dist/my-logs/index.html', '/my-logs/', true],
  ['dist/private/index.html', '/private/', true],
  ['dist/about/index.html', '/about/', false],
  ['dist/contact/index.html', '/contact/', false],
  ['dist/privacy/index.html', '/privacy/', false],
  ['dist/terms/index.html', '/terms/', false],
  ['dist/methodology/index.html', '/methodology/', false],
  ['dist/changelog/index.html', '/changelog/', false],
];

const siteConfigText = fs.readFileSync('src/config/site.ts', 'utf8');
const isPreviewDefault = !process.env.PUBLIC_SITE_ORIGIN && /\.pages\.dev/i.test(siteConfigText);
const expectedOrigin = (process.env.PUBLIC_SITE_ORIGIN || 'https://mileage-expense-studio.pages.dev').replace(/\/+$/, '');

const titles = new Set();
for (const [file, route, expectNoindex] of routes) {
  const html = fs.readFileSync(file, 'utf8');
  const titleMatch = html.match(/<title>(.*?)<\/title>/);
  const descMatch = html.match(/<meta\s+name="description"\s+content="(.*?)"/);
  const canonMatch = html.match(/<link\s+rel="canonical"\s+href="(.*?)"/);
  const hasNoindex = /<meta\s+name="robots"\s+content="noindex/.test(html);
  if (!titleMatch) throw new Error(`Missing title: ${route}`);
  if (titles.has(titleMatch[1])) throw new Error(`Duplicate title: ${titleMatch[1]}`);
  titles.add(titleMatch[1]);
  if (!descMatch) throw new Error(`Missing meta description: ${route}`);
  if (!canonMatch || canonMatch[1] !== `${expectedOrigin}${route}`) {
    throw new Error(`Bad canonical: ${route} -> ${canonMatch?.[1]} (expected ${expectedOrigin}${route})`);
  }
  if (isPreviewDefault) {
    if (!hasNoindex) throw new Error(`Preview build must set noindex on ${route}`);
  } else {
    if (expectNoindex && !hasNoindex) throw new Error(`Expected noindex missing: ${route}`);
    if (!expectNoindex && hasNoindex) throw new Error(`Unexpected noindex on public route: ${route}`);
  }
  if (!expectNoindex && !sitemap.includes(`${expectedOrigin}${route}`)) {
    throw new Error(`Public route missing from sitemap: ${expectedOrigin}${route}`);
  }
  console.log(`SEO PASS: ${route} | ${titleMatch[1]}`);
}
console.log(`MODE: ${isPreviewDefault ? 'PREVIEW (noindex active until custom domain set)' : 'PRODUCTION'} | ORIGIN: ${expectedOrigin}`);
console.log('ALL OFFLINE SEO & LOCK CHECKS PASSED.');
