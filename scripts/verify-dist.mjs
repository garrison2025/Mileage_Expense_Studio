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
];
for (const d of downloads) {
  const st = fs.statSync(path.join('dist', 'downloads', d));
  if (st.size < 1000) throw new Error(`Download too small: ${d}`);
  console.log(`DOWNLOAD PASS: ${d} (${st.size} bytes)`);
}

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
  ['dist/my-logs/index.html', '/my-logs/', true],
  ['dist/private/index.html', '/private/', true],
  ['dist/about/index.html', '/about/', false],
  ['dist/contact/index.html', '/contact/', false],
  ['dist/privacy/index.html', '/privacy/', false],
  ['dist/terms/index.html', '/terms/', false],
  ['dist/methodology/index.html', '/methodology/', false],
  ['dist/changelog/index.html', '/changelog/', false],
];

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
  if (!canonMatch || !canonMatch[1].endsWith(route)) {
    throw new Error(`Bad canonical: ${route} -> ${canonMatch?.[1]}`);
  }
  if (expectNoindex && !hasNoindex) throw new Error(`Expected noindex missing: ${route}`);
  if (!expectNoindex && hasNoindex) throw new Error(`Unexpected noindex on public route: ${route}`);
  if (!expectNoindex && !sitemap.includes(route)) throw new Error(`Public route missing from sitemap: ${route}`);
  console.log(`SEO PASS: ${route} | ${titleMatch[1]}`);
}
console.log('ALL OFFLINE SEO & LOCK CHECKS PASSED.');
