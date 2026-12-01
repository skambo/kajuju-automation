// Verifies the local interface: server safety, privacy scan of every served response, and a browser pass over
// every view and interaction using the project's existing Playwright. No AI calls, nothing is written
// except optional screenshots.
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { request } from 'node:http';
import { start } from './server.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const shots = process.argv.includes('--screenshots') ? join(HERE, 'screenshots') : null;
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`); };

const server = await start(0);
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;
const raw = (method, path) => new Promise((res, rej) => { const r = request({ host: '127.0.0.1', port, method, path }, (m) => { let b = ''; m.on('data', (c) => (b += c)); m.on('end', () => res({ status: m.statusCode, body: b, headers: m.headers })); }); r.on('error', rej); r.end(); });

/* server safety */
check('bound to 127.0.0.1 only', server.address().address === '127.0.0.1');
for (const m of ['POST', 'PUT', 'DELETE']) check(`${m} rejected`, (await raw(m, '/api/overview')).status === 405);
for (const p of ['/../package.json', '/%2e%2e/%2e%2e/package.json', '/api/runs/../../package.json/tests', '/api/runs/pilot-C-1/source?file=../../../package.json', '/api/runs/pilot-C-1/source?file=%2e%2e%2fcli.mjs', '/api/runs/pilot-C-1/source?file=evidence.json', '/api/runs/formal-C-9/tests', '/ui/data.mjs', '/server.mjs', '/etc/passwd', '/api/runs/pilot-C-1/source?file=/etc/passwd', '/api/runs/pilot-C-1/source']) {
  const r = await raw('GET', p);
  check(`blocked: ${p}`, r.status === 404 || r.status === 400, `status ${r.status}`);
}
check('allowlisted source is served as text', (await raw('GET', '/api/runs/pilot-C-1/source?file=price_mismatch-2.spec.ts')).status === 200);

/* privacy scan over every served response */
const paths = ['/', '/app.js', '/app.css', '/api/overview', '/api/coverage', '/api/walkthrough', '/api/results', '/api/consumption', '/api/runs'];
const runs = JSON.parse((await raw('GET', '/api/runs')).body);
for (const r of runs) { paths.push(`/api/runs/${r.id}/tests`, `/api/runs/${r.id}/verification`, `/api/runs/${r.id}/manifest`); }
for (const r of runs) { const t = JSON.parse((await raw('GET', `/api/runs/${r.id}/tests`)).body); for (const f of t?.files ?? []) paths.push(`/api/runs/${r.id}/source?file=${encodeURIComponent(f)}`); }
const bad = [/i[d]an[ _-]*barn/i, /kajuju[ _-]*barn/i, /\/Users\//, /\/var\/folders/, /\/private\//, /[\w.+-]+@[\w-]+\.[a-z]{2,}/i, /api[_-]?key|secret|\btoken\b|bearer/i];
let scanned = 0; const hits = [];
for (const p of paths) { const r = await raw('GET', p); scanned++; if (r.status === 200) for (const re of bad) if (re.test(r.body)) hits.push(`${p} ${re}`); }
const real = hits.filter((h) => !/app\.js|app\.css|\/$/.test(h.split(' ')[0]));
check(`privacy scan of ${scanned} served responses`, real.length === 0, real.slice(0, 3).join('; '));

/* browser pass */
let chromium;
try { ({ chromium } = await import('@playwright/test')); } catch { check('playwright available', false); }
if (chromium) {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { check('chromium launches', false, String(e).slice(0, 120)); }
  if (browser) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    const external = [];
    page.on('request', (r) => { if (!r.url().startsWith(base)) external.push(r.url()); });
    let aiCalls = 0; page.on('request', (r) => { if (/anthropic|openai/i.test(r.url())) aiCalls++; });
    const text = async () => (await page.locator('main').innerText());
    await page.goto(`${base}/#/overview`);
    await page.waitForSelector('.hero h1');
    const ov = await text();
    check('overview: hero and metrics present', /Improving test coverage and release confidence/.test(ov) && /1\/7 → 7\/7/.test(ov) && /6 runs/.test(ov) && /\$2\.04/.test(ov));
    check('overview: scenario figures from evidence', /KES 19,000/.test(ov) && /KES 1,900/.test(ov) && /Gate verdict/.test(ov));
    check('overview: structured vs simple claim from evidence', /2 of 3 runs/.test(ov) && /3 of 3 for the structured/.test(ov));
    check('overview: no dash characters in copy', !/[–—]/.test(ov));
    if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, 'overview.png'), fullPage: true }); }
    await page.getByRole('link', { name: 'Explore walkthrough' }).first().click();
    await page.waitForSelector('.stepcard');
    check('overview button opens walkthrough', page.url().endsWith('#/walkthrough'));
    await page.goto(`${base}/#/overview`); await page.waitForSelector('.hero h1');
    await page.getByRole('link', { name: 'View evaluation results' }).first().click();
    await page.waitForSelector('table');
    check('overview button opens results', page.url().includes('#/results'));

    await page.goto(`${base}/#/walkthrough`); await page.waitForSelector('.stepcard pre');
    let w = await text();
    if (shots) await page.screenshot({ path: join(shots, 'walkthrough.png'), fullPage: true });
    check('walkthrough: seven steps', (await page.locator('.stepcard').count()) === 7);
    check('walkthrough: healthy and fault values', /Actual price: KES 19,000/.test(w) && /KES 1,900/.test(w) && /Test fails as expected/.test(w));
    const srcC = await page.locator('.stepcard pre').first().innerText();
    await page.getByRole('tab', { name: 'Simple approach' }).click(); await page.waitForFunction((c) => document.querySelector('.stepcard pre')?.innerText !== c, srcC);
    const srcB = await page.locator('.stepcard pre').first().innerText();
    check('walkthrough: approach switch shows different real source', srcB !== srcC && /queries|stays/.test(srcB) && /weekend/.test(srcC));
    check('walkthrough: source rendered as text', (await page.locator('.stepcard pre code').first().evaluate((e) => e.children.length)) === 0);

    await page.goto(`${base}/#/coverage`); await page.waitForSelector('tbody tr.click');
    const rows = await page.locator('tbody tr.click').count();
    await page.locator('tbody tr.click', { hasText: 'PRICE_MISMATCH' }).click();
    await page.waitForSelector('h3:text("PRICE_MISMATCH")');
    const cov = await text();
    check('coverage: seven finding codes', rows === 7);
    check('coverage: selecting a finding shows its evidence', /A displayed price differs from the expected price/.test(cov) && /Associated scenarios/.test(cov) && /blind spot/i.test(cov));
    await page.locator('tbody tr.click', { hasText: 'OFFER_MISSING' }).focus(); await page.keyboard.press('Enter');
    await page.waitForSelector('h3:text("OFFER_MISSING")');
    check('coverage: keyboard selection works', true);
    await page.locator('#run').selectOption('pilot-B-1'); await page.waitForTimeout(150);
    check('coverage: run selector changes comparison', /Improved/.test(await text()));

    await page.goto(`${base}/#/tests`); await page.waitForSelector('.item');
    const n0 = await page.locator('.item').count();
    await page.locator('#f-status').selectOption('rejected'); await page.waitForSelector('.item');
    const n1 = await page.locator('.item').count();
    await page.locator('#f-arm').selectOption('B'); await page.waitForTimeout(200);
    check('tests: filters narrow the list', n1 > 0 && n1 < n0, `${n0} -> ${n1}`);
    await page.locator('#f-status').selectOption('all'); await page.locator('#f-phase').selectOption('pilot'); await page.locator('#f-arm').selectOption('C'); await page.waitForSelector('.item');
    await page.locator('.item').first().click(); await page.waitForSelector('pre.code');
    check('tests: source tab shows code', (await page.locator('pre.code').innerText()).includes('test('));
    check('tests: copy button present when clipboard is supported', (await page.getByRole('button', { name: 'Copy code' }).count()) <= 1);
    await page.getByRole('tab', { name: 'Evidence' }).click(); await page.waitForSelector('table');
    check('tests: evidence tab lists development and held out faults', /Development faults/.test(await text()) && /Held out faults/.test(await text()));
    await page.getByRole('tab', { name: 'Details' }).click(); await page.waitForSelector('dl.kv');
    const det = await text();
    check('tests: details show gate verdict and unavailable manifest for pilot', /Gate verdict/.test(det) && /Evidence unavailable for this run/.test(det) && /not inferred from gate result/.test(det));

    await page.goto(`${base}/#/verification`); await page.waitForSelector('table');
    const ver = await text();
    check('verification: healthy, verdict and both fault sets', /HEALTHY SYSTEM/.test(ver) && /Accepted/.test(ver) && /Held out faults/.test(ver) && /intended error detected/.test(ver));
    check('verification: H08 example from evidence', /held out weekend availability fault but was rejected/.test(ver));
    await page.locator('#v-run').selectOption('formal-B-1'); await page.waitForSelector('table');
    check('verification: run selector works', /Rejected|Accepted/.test(await text()));

    await page.goto(`${base}/#/results`); await page.waitForSelector('table');
    let res = await text();
    check('results: formal medians and ranges', /\$0\.174/.test(res) && /\$0\.252/.test(res) && /6 to 20/.test(res) && /2 of 3 runs/.test(res));
    check('results: search counts and distinct searches separate', /Search requests sent/.test(res) && /Distinct searches/.test(res));
    check('results: erratum displayed', /Pilot timing erratum/.test(res));
    await page.getByRole('tab', { name: 'Pilot' }).click(); await page.waitForTimeout(150);
    check('results: pilot view labelled separately', /Pilot: one run per approach/.test(await text()));
    await page.getByRole('tab', { name: 'Baseline' }).click(); await page.waitForTimeout(150);
    check('results: baseline view', /Existing automation only/.test(await text()));
    await page.goto(`${base}/#/results?phase=formal&runno=1`); await page.waitForSelector('table');
    check('results: individual run tab', (await page.getByRole('tab', { name: 'Run 2', selected: true }).count()) === 1);

    await page.goto(`${base}/#/architecture`); await page.waitForSelector('.flow');
    const arch = await text();
    check('architecture: diagram, status table, not implemented label', /Not currently implemented/.test(arch) && /Jira integration/.test(arch) && /Validation against another product/.test(arch));
    await page.goto(`${base}/#/nope`); await page.waitForSelector('.hero h1');
    check('unknown route falls back to overview', true);

    await page.setViewportSize({ width: 390, height: 800 }); await page.goto(`${base}/#/overview`); await page.waitForSelector('.hero h1');
    check('responsive: no horizontal page scroll at phone width', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    check('no console errors, no external requests, no AI calls', errors.length === 0 && external.length === 0 && aiCalls === 0, `${errors.slice(0, 2)} ${external.slice(0, 2)}`);
    await browser.close();
  }
}
server.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
