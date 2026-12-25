import { test, expect } from '@playwright/test';

async function findUnnamedControls(page: import('@playwright/test').Page): Promise<string[]> {
  return page.evaluate(() => {
    return Array.from(document.querySelectorAll(
      'button, input:not([type="hidden"]), select, textarea, a[href]'
    )).filter(element => {
      const el = element as HTMLElement;
      if (el.closest('[hidden], [inert], [aria-hidden="true"]') || el.getClientRects().length === 0) {
        return false;
      }
      let ancestor: HTMLElement | null = el;
      while (ancestor) {
        const style = getComputedStyle(ancestor);
        if (style.display === 'none' || style.visibility === 'hidden' ||
            style.visibility === 'collapse' || style.contentVisibility === 'hidden') {
          return false;
        }
        ancestor = ancestor.parentElement;
      }
      const labelledBy = (el.getAttribute('aria-labelledby') || '').split(/\s+/)
        .filter(Boolean)
        .map(id => document.getElementById(id)?.textContent?.trim() || '')
        .filter(Boolean).join(' ');
      const nativeLabels = ('labels' in el
        ? Array.from((el as HTMLInputElement).labels || [])
            .map(label => label.textContent?.trim() || '').filter(Boolean).join(' ')
        : '');
      const input = el instanceof HTMLInputElement ? el : null;
      const valueName = input && ['button', 'submit', 'reset'].includes(input.type)
        ? input.value.trim() : '';
      const imageInputAlt = input?.type === 'image' ? input.alt.trim() : '';
      const supportsContentName = el instanceof HTMLButtonElement || el instanceof HTMLAnchorElement;
      const contentName = supportsContentName ? el.innerText?.trim() || '' : '';
      const imageAlt = supportsContentName ? el.querySelector('img')?.getAttribute('alt') || '' : '';
      const svgTitle = supportsContentName ? el.querySelector('svg title')?.textContent?.trim() || '' : '';
      const labelled = el.getAttribute('aria-label') || labelledBy ||
        el.getAttribute('title') || nativeLabels ||
        valueName || imageInputAlt || contentName || imageAlt || svgTitle;
      return !labelled;
    }).map(element => element.tagName.toLowerCase() + '.' + (element as HTMLElement).className);
  });
}

type RailGroups = Record<string, string[]>;
type RailContract = Record<string, RailGroups>;

async function measureLayoutRails(page: import('@playwright/test').Page, groups: RailGroups) {
  return page.evaluate(groups => {
    const issues: string[] = [];
    const measurements: {group:string;region:string;left:number;right:number;width:number}[] = [];
    const marked = Array.from(document.querySelectorAll<HTMLElement>('[data-layout-group][data-layout-region]'));
    for (const [group, regions] of Object.entries(groups)) {
      const rects = regions.map(region => {
        const matches = marked.filter(el=>el.dataset.layoutGroup===group && el.dataset.layoutRegion===region &&
          !el.closest('[hidden]') && el.getClientRects().length>0 &&
          getComputedStyle(el).visibility==='visible' && el.getBoundingClientRect().width>0 && el.getBoundingClientRect().height>0);
        if(matches.length!==1) { issues.push(group+'/'+region+': expected 1 visible region, found '+matches.length); return null; }
        const r = matches[0].getBoundingClientRect();
        const result={group,region,left:r.left,right:r.right,width:r.width};
        measurements.push(result);
        return result;
      });
      const anchor=rects[0];
      if(anchor) for(const r of rects.slice(1)) {
        if(r && (Math.abs(r.left-anchor.left)>2 || Math.abs(r.right-anchor.right)>2))
          issues.push(group+'/'+r.region+': unequal rail edges relative to '+anchor.region+' (left '+(r.left-anchor.left).toFixed(2)+', right '+(r.right-anchor.right).toFixed(2)+')');
      }
    }
    return {issues,measurements};
  },groups);
}

function parseRailContract(raw:string|undefined, routes:string[]): RailContract|undefined {
  if(raw===undefined) return undefined;
  const value=JSON.parse(raw);
  if(!value || typeof value!=='object' || Array.isArray(value) ||
    Object.keys(value).length!==new Set(routes).size ||
    routes.some(route=>!Object.prototype.hasOwnProperty.call(value,route))) throw Error('QA_LAYOUT_RAILS_JSON must declare every tested route exactly once.');
  for(const [route, groups] of Object.entries(value)) {
    if(!groups || typeof groups!=='object' || Array.isArray(groups)) throw Error('Invalid rail groups: '+route);
    for(const [group, regions] of Object.entries(groups)) {
      if(!group.trim() || !Array.isArray(regions) || regions.length<2 ||
        regions.some(region=>typeof region!=='string'||!region.trim()) || new Set(regions).size!==regions.length)
        throw Error('Invalid layout group '+route+'/'+group+'; provide at least two unique region names.');
    }
  }
  return value as RailContract;
}

const routes = JSON.parse(process.env.QA_ROUTES_JSON || '[]') as string[];
if (!Array.isArray(routes) || routes.length === 0 ||
    routes.some(route => typeof route !== 'string' || !route.startsWith('/') || route.startsWith('//'))) {
  throw new Error('QA_ROUTES_JSON must be a nonempty JSON array of same-site absolute paths.');
}

const railContract = parseRailContract(process.env.QA_LAYOUT_RAILS_JSON, routes);

const viewports = [
  { name: 'mobile-360', width: 360, height: 800 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'desktop-1440', width: 1440, height: 900 },
];

for (const route of routes) {
  for (const viewport of viewports) {
    test(route + ' · ' + viewport.name + ' · layout and runtime', async ({ page }, testInfo) => {
      const uncaught: string[] = [];
      page.on('pageerror', error => uncaught.push(error.message));
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const response = await page.goto(route, { waitUntil: 'domcontentloaded' });
      expect(response, 'No document response for ' + route).not.toBeNull();
      expect(response!.status(), 'HTTP status for ' + route).toBeLessThan(400);
      await page.waitForLoadState('load', { timeout: 8_000 }).catch(() => undefined);
      await page.evaluate(async () => { await document.fonts.ready; });

      await expect(page).toHaveTitle(/\S/);
      await expect(page.locator('html')).toHaveAttribute('lang', /\S+/);
      await expect(page.locator('meta[name="viewport"]')).toHaveCount(1);

      const layout = await page.evaluate(() => {
        const root = document.documentElement;
        const visibleBrokenImages = Array.from(document.images).filter(image => {
          const rect = image.getBoundingClientRect();
          const visible = rect.width > 0 && rect.height > 0 &&
            rect.bottom > 0 && rect.top < window.innerHeight;
          return visible && image.complete && image.naturalWidth === 0;
        }).map(image => image.currentSrc || image.src);
        return {
          width: window.innerWidth,
          documentWidth: Math.max(root.scrollWidth, document.body?.scrollWidth || 0),
          visibleBrokenImages,
        };
      });
      expect(layout.documentWidth, 'Horizontal overflow: ' + JSON.stringify(layout))
        .toBeLessThanOrEqual(layout.width + 1);
      expect(layout.visibleBrokenImages, 'Visible images must load').toEqual([]);
      const unnamedControls = await findUnnamedControls(page);
      expect(unnamedControls, 'Interactive controls need accessible names').toEqual([]);
      expect(uncaught, 'Uncaught browser runtime errors').toEqual([]);

      if (process.env.QA_PRIMARY_TASK_SELECTOR) {
        await expect(page.locator(process.env.QA_PRIMARY_TASK_SELECTOR)).toBeVisible();
      }
      if (railContract) {
        const rails = await measureLayoutRails(page, railContract[route]);
        await testInfo.attach('layout-rails', {body:JSON.stringify(rails,null,2),contentType:'application/json'});
        expect(rails.issues, 'Shared content rail mismatch').toEqual([]);
      }
      if (process.env.QA_TYPOGRAPHY === '1') {
        const roles = await page.locator('[data-type-role]:visible').evaluateAll(elements => elements.map(element => {
          const s = getComputedStyle(element);
          return { role: element.getAttribute('data-type-role'), size: s.fontSize, weight: s.fontWeight,
            line: s.lineHeight, tracking: s.letterSpacing, family: s.fontFamily };
        }));
        expect(roles.length, 'Annotate representative visible typography roles').toBeGreaterThan(0);
        await testInfo.attach('typography-computed', { body: JSON.stringify(roles, null, 2), contentType: 'application/json' });
        // These are narrow reflow diagnostics, not real zoom, contrast or aesthetic checks.
        if (viewport.name === 'mobile-390') {
          await page.setViewportSize({ width: 320, height: 800 });
          const reflow = async () => page.evaluate(() => ({
            width: window.innerWidth,
            content: Math.max(document.documentElement.scrollWidth, document.body?.scrollWidth || 0)
          }));
          let dims = await reflow();
          expect(dims.content, '320 CSS px reflow').toBeLessThanOrEqual(dims.width + 1);
          const spacing = await page.addStyleTag({content: 'body * { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } p { margin-block-end: 2em !important; }'});
          dims = await reflow();
          expect(dims.content, 'Text-spacing override: document reflow').toBeLessThanOrEqual(dims.width + 1);
          await spacing.evaluate(el => (el as Element).remove());
          const resize = await page.evaluate(() => {
            const root = document.documentElement;
            const previous = root.getAttribute('style');
            root.style.setProperty('font-size', (parseFloat(getComputedStyle(root).fontSize) * 2) + 'px', 'important');
            return previous;
          });
          dims = await reflow();
          expect(dims.content, '200% root-size simulation: document reflow').toBeLessThanOrEqual(dims.width + 1);
          await page.evaluate(previous => {
            if (previous === null) document.documentElement.removeAttribute('style');
            else document.documentElement.setAttribute('style', previous);
          }, resize);
          await page.setViewportSize({ width: viewport.width, height: viewport.height });
        }
      }
      if (process.env.QA_CAPTURE_SCREENSHOTS === '1') {
        await page.screenshot({
          path: testInfo.outputPath(testInfo.project.name + '-' + viewport.name + '.png'),
          fullPage: true,
          animations: 'disabled',
        });
      }
    });
  }
}

test('accessible-name check does not treat option text or textarea contents as labels', async ({ page }) => {
  await page.setContent(`<!doctype html>
      <html lang="en"><body>
        <select class="unlabelled-select"><option>Choose a size</option></select>
        <textarea class="unlabelled-textarea">Default notes</textarea>
        <label for="named-select">Named size</label>
        <select id="named-select"><option>Small</option></select>
      </body></html>`);
  const unnamed = await findUnnamedControls(page);
  expect(unnamed).toEqual([
    'select.unlabelled-select',
    'textarea.unlabelled-textarea',
  ]);
});

test('accessible-name check honors native labels and ignores hidden inactive controls', async ({ page }) => {
  await page.setContent(`<!doctype html>
      <html lang="en"><body>
        <button>Save</button>
        <label for="amount">Amount</label><input id="amount">
        <label>Size <select class="wrapped-select"><option>Large</option></select></label>
        <textarea aria-label="Notes">Default notes</textarea>
        <input type="submit" value="Submit">
        <div hidden><button class="hidden-button"></button></div>
        <dialog><button class="closed-dialog-button"></button></dialog>
        <nav aria-hidden="true"><a href="#inactive" class="inactive-link">Inactive</a></nav>
      </body></html>`);
  const unnamed = await findUnnamedControls(page);
  expect(unnamed).toEqual([]);
});

test('layout rails detect unexplained narrow or offset peer sections, not narrow nested prose', async ({ page }) => {
  await page.setViewportSize({width:1440,height:900});
  await page.setContent(`<style>body{margin:0}.rail{width:80%;margin:auto;min-height:50px}.narrow{width:50%}.offset{margin-left:5%}.reading{max-width:45ch}</style>
    <header class="rail" data-layout-group="page" data-layout-region="hero">Title</header>
    <section class="rail" data-layout-group="page" data-layout-region="tool">Tool</section>
    <section class="rail" data-layout-group="page" data-layout-region="result"><p class="reading">Narrow text is intentional.</p></section>`);
  const groups={page:['hero','tool','result']};
  expect((await measureLayoutRails(page,groups)).issues).toEqual([]);
  await page.locator('[data-layout-region="result"]').evaluate(el=>el.classList.add('narrow'));
  expect((await measureLayoutRails(page,groups)).issues.join(' ')).toContain('unequal rail edges');
  await page.locator('[data-layout-region="result"]').evaluate(el=>{el.classList.remove('narrow');el.classList.add('offset');});
  expect((await measureLayoutRails(page,groups)).issues.join(' ')).toContain('unequal rail edges');
  await page.locator('[data-layout-region="result"]').evaluate(el=>el.remove());
  expect((await measureLayoutRails(page,groups)).issues.join(' ')).toContain('found 0');
  await page.locator('[data-layout-region="tool"]').evaluate(el=>el.after(el.cloneNode(true)));
  expect((await measureLayoutRails(page,groups)).issues.join(' ')).toContain('found 2');
});
test('layout rail contracts reject missing routes and invalid groups', () => {
  expect(()=>parseRailContract('{" /":{}}',['/'])).toThrow();
  expect(()=>parseRailContract('{"/":{"page":["hero"]}}',['/'])).toThrow();
  expect(()=>parseRailContract('{"/":{"page":["hero","hero"]}}',['/'])).toThrow();
  expect(parseRailContract('{"/":{"page":["hero","tool"]}}',['/'])).toEqual({'/':{page:['hero','tool']}});
});
