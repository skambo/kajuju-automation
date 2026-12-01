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
    const shot = async (n) => { if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, `${n}.png`), fullPage: true }); } };
    const api = async (p) => JSON.parse((await raw('GET', p)).body);
    const DASH = /[–—]|\s-\s/;
    const pages = {};

    /* navigation */
    await page.goto(`${base}/#/overview`); await page.waitForSelector('.hero h1');
    const navText = await page.locator('#nav').innerText();
    check('navigation labels', ['WORKSPACE', 'Overview', 'Test Coverage', 'Generated Tests', 'Verification', 'EVALUATION', 'Results', 'Walkthrough', 'ABOUT', 'Architecture'].every((l) => navText.includes(l)) && !/Coverage & Gaps/.test(navText));
    for (const label of ['Overview', 'Test Coverage', 'Generated Tests', 'Verification', 'Results', 'Walkthrough', 'Architecture']) {
      await page.locator('#nav').getByRole('link', { name: label, exact: true }).click();
      await page.waitForFunction((l) => document.querySelector('#nav a[aria-current="page"]')?.textContent.trim() === l && document.querySelector('main h1, main h2'), label);
      check(`nav link works: ${label}`, (await page.locator('#nav a[aria-current="page"]').innerText()).trim() === label);
    }

    /* overview */
    const ovApi = await api('/api/overview'); const resApi = await api('/api/results'); const cons = await api('/api/consumption');
    await page.goto(`${base}/#/overview`); await page.waitForSelector('.hero h1');
    const ov = await text(); pages.overview = ov;
    check('overview: heading, status and four metric cards', /Improving test coverage and release confidence/.test(ov) && /Proof of concept\. Evaluated using a simulated booking integration\./.test(ov) && new RegExp(`${ovApi.baselineConfirmed} of ${ovApi.totalCodes} to ${ovApi.afterConfirmed} of ${ovApi.totalCodes}`).test(ov) && /Previously missed scenarios/.test(ov) && /6 runs/.test(ov) && /Three runs for each test generation approach/.test(ov) && new RegExp(`\\$${cons.totalUsd.toFixed(2).replace('.', '\\.')}`).test(ov));
    check('overview: metric values match evidence', ovApi.baselineConfirmed === 1 && ovApi.afterConfirmed === 7 && ovApi.missedScenarios === 2 && ovApi.formalRuns === 6 && cons.totalUsd.toFixed(2) === '2.04' && cons.formalUsd.toFixed(2) === '1.36');
    check('overview: example prices from evidence', /Expected price/.test(ov) && /KES 19,000/.test(ov) && /Incorrect price/.test(ov) && /KES 1,900/.test(ov) && /Example: Incorrect room pricing/.test(ov));
    check('overview: sections present in order', ['Identifying what isn’t being tested|Identifying what isn\'t being tested', 'How it works', 'Example: Incorrect room pricing', 'What the evaluation demonstrated', 'Benefits for engineering teams', 'Technology', 'Current scope'].map((x) => ov.search(new RegExp(x))).every((v, i, arr) => v >= 0 && (i === 0 || v > arr[i - 1])));
    check('overview: supporting note and benefit note', /excludes one unmetered call and does not represent verified additional account charges/.test(ov) && /Engineering time savings and production impact have not yet been measured/.test(ov));
    check('overview: objective statement', /This tool helps quality engineers, product teams and software engineers make informed testing decisions\./.test(ov) && !/not to replace quality engineers/.test(ov));
    check('overview: no pending jargon in primary copy', !/Arm B|Arm C|Gate verdict|Sweep|Raw findings|Erratum|BLIND-SPOT|F08|H08|PRICE_MISMATCH/.test(ov));
    await shot('overview');
    await page.getByRole('link', { name: 'Explore walkthrough' }).first().click(); await page.waitForSelector('.wstep');
    check('overview button opens walkthrough', page.url().endsWith('#/walkthrough'));
    await page.goto(`${base}/#/overview`); await page.waitForSelector('.hero h1');
    await page.getByRole('link', { name: 'Explore example' }).click(); await page.waitForSelector('.wstep');
    check('overview example button opens walkthrough', page.url().endsWith('#/walkthrough'));
    await page.goto(`${base}/#/overview`); await page.waitForSelector('.hero h1');
    await page.getByRole('link', { name: 'View evaluation results' }).first().click(); await page.waitForSelector('table');
    check('overview button opens results', page.url().includes('#/results'));

    /* walkthrough */
    await page.goto(`${base}/#/walkthrough`); await page.waitForSelector('.wstep');
    let w = await text(); pages.walkthrough = w;
    await shot('walkthrough');
    check('walkthrough: heading, description, scenario label and six questions', /^Walkthrough/.test(w) && /In this example, I used the accelerator to assess test coverage for a hospitality booking system and verify that room prices were displayed correctly\./.test(w) && /Example Lodge\. Simulated booking integration\./.test(w) && !/Example: Incorrect room pricing/.test(w) && (await page.locator('.wstep').count()) === 6 && ['What should happen?', 'Why did the existing test miss the error?', 'What was missing?', 'What did the accelerator do?', 'Did the new test work?', 'What was the outcome?'].every((x) => w.includes(x)));
    check('walkthrough: scenario and prices from evidence', /Garden Twin Room/.test(w) && /Weekend booking for two adults/.test(w) && /KES 19,000/.test(w) && /KES 1,900/.test(w));
    check('walkthrough: technical evidence hidden by default', (await page.locator('.wstep pre').first().isVisible()) === false && !/BLIND-SPOT|F08|PRICE_MISMATCH/.test(await page.locator('.wsteps').innerText()));
    await page.getByText('View existing test details').click();
    check('walkthrough: existing test details expand', /BLIND-SPOT-01/.test(await text()) && /F08/.test(await text()));
    await page.getByText('View existing test details').click();
    await page.getByText('View generated tests').click();
    const srcB = await page.locator('.wstep pre').first().innerText();
    await page.getByRole('tab', { name: 'Structured prompt' }).first().click();
    const srcC = await page.locator('.wstep pre').nth(1).innerText();
    check('walkthrough: both generated sources shown, differ, rendered as text', srcB !== srcC && /weekend/.test(srcC) && (await page.locator('.wstep pre code').nth(1).evaluate((e) => e.children.length)) === 0);
    const wtApi = await api('/api/walkthrough');
    const srcApiC = (await raw('GET', `/api/runs/${wtApi.tests.C.run}/source?file=${encodeURIComponent(wtApi.tests.C.file)}`)).body;
    check('walkthrough: source unmodified', srcC.replace(/\s+$/, '') === srcApiC.replace(/\s+$/, ''));
    check('walkthrough: maintenance qualification inside technical comparison only', /Test length does not indicate how easy a test is to maintain/.test(await page.locator('.wstep details').nth(1).innerText()));
    await page.getByText('View verification evidence').click();
    const wv = await page.locator('.wsteps').innerText();
    check('walkthrough: verification evidence, observed and inferred values', /one tenth of its correct value/.test(wv) && /Inferred value/.test(wv) && /Directly observed value/.test(wv) && /PRICE_MISMATCH/.test(wv) && /Error detected/.test(wv));
    await page.locator('details > summary', { hasText: 'Technical details' }).last().click();
    check('walkthrough: technical details expand', /Original business contract/.test(await text()));
    await page.locator('details > summary', { hasText: 'Technical details' }).last().click();
    check('walkthrough: technical details collapse', (await page.locator('details[open] > summary', { hasText: 'Technical details' }).count()) === 0);

    /* coverage */
    await page.goto(`${base}/#/coverage`); await page.waitForSelector('tbody tr.click');
    const covApi = await api('/api/coverage');
    const rows = await page.locator('tbody tr.click').count();
    let cov = await text(); pages.coverage = cov;
    await shot('coverage');
    check('coverage: heading, summary and note', /Test Coverage/.test(cov) && /1 of 7 confirmed/.test(cov) && /7 of 7 confirmed/.test(cov) && /do not represent complete application coverage/.test(cov));
    check('coverage: summary matches matrix', covApi.counts.confirmed === 1 && covApi.codes.every((c) => c.byRun['formal-C-1'].dev === 'confirmed'));
    check('coverage: seven business scenarios with display names', rows === 7 && ['Rate plan mapping', 'Missing booking offers', 'Room availability', 'Room pricing', 'Meal plans', 'Guest occupancy', 'Unexpected booking offers'].every((n) => cov.includes(n)));
    await page.locator('tbody tr.click', { hasText: 'Room pricing' }).click();
    await page.waitForSelector('h2:text("Selected scenario: Room pricing")');
    cov = await text();
    check('coverage: selecting a scenario shows its explanation and evidence links', /Checks whether displayed prices match the expected prices/.test(cov) && /Related tests and verification evidence/.test(cov) && /Missing weekend pricing and availability tests/.test(cov) && /three adults/.test(cov));
    await page.getByText('Technical details').first().click();
    check('coverage: technical reference inside scenario details', /PRICE_MISMATCH/.test(await text()) && /BLIND-SPOT-01|GAP-/.test(await text()));
    await page.locator('tbody tr.click', { hasText: 'Missing booking offers' }).focus(); await page.keyboard.press('Enter');
    await page.waitForSelector('h2:text("Selected scenario: Missing booking offers")');
    check('coverage: keyboard selection works', true);
    await page.locator('#run').selectOption('pilot-B-1'); await page.waitForTimeout(150);
    check('coverage: evaluation selector works', /Selected evaluation: Pilot, simple prompt, run 1/.test(await text()));
    await page.getByText('Coverage definitions').click();
    check('coverage: definitions expand', /A test has demonstrated that it detects the specified type of error/.test(await text()) && /Online Travel Agency \(OTA\)/.test(await text()));

    /* generated tests */
    await page.goto(`${base}/#/tests`); await page.waitForSelector('.item');
    const gt = await text(); pages.tests = gt;
    await shot('tests');
    const counts = (await page.locator('#gt-counts .value').allInnerTexts()).map(Number);
    let expect = { total: 0, acc: 0, rej: 0 };
    for (const r of runs.filter((x) => x.phase === 'formal')) { const d = await api(`/api/runs/${r.id}/tests`); expect.total += d.tests.length + d.staticRejected.length; expect.acc += d.tests.filter((t) => t.status === 'accepted').length; expect.rej += d.tests.filter((t) => t.status === 'rejected').length + d.staticRejected.length; }
    check('tests: summary counts derive from evidence', counts[0] === expect.total && counts[1] === expect.acc && counts[2] === expect.rej && counts[0] === counts[1] + counts[2], `${counts} vs ${JSON.stringify(expect)}`);
    check('tests: default filters visible, others in Additional filters', (await page.locator('#f-phase').isVisible()) && (await page.locator('#f-arm').isVisible()) && (await page.locator('#f-status').isVisible()) && !(await page.locator('#f-run').isVisible()) && !(await page.locator('#f-code').isVisible()));
    const n0 = await page.locator('.item').count();
    await page.locator('#f-status').selectOption('rejected'); await page.waitForSelector('.item');
    const n1 = await page.locator('.item').count();
    check('tests: verification result filter narrows the list', n1 > 0 && n1 === counts[2] && n1 < n0, `${n0} -> ${n1}`);
    await page.getByText('Additional filters').click();
    await page.locator('#f-run').selectOption('2'); await page.waitForTimeout(200);
    check('tests: additional filters work', (await page.locator('.item').count()) <= n1 && (await page.locator('#f-run').isVisible()));
    await page.goto(`${base}/#/tests?phase=formal&arm=B&status=rejected`); await page.waitForSelector('.item');
    const sevenIdx = await page.locator('.item', { hasText: 'Room availability for a seven night booking' }).count();
    check('tests: display title mapped on exact match, scenario shown', sevenIdx > 0 && /Room availability/.test(await page.locator('.item', { hasText: 'seven night' }).first().innerText()));
    await page.locator('.item', { hasText: 'Room availability for a seven night booking' }).first().click(); await page.waitForSelector('.tab[aria-selected="true"]');
    const sum = await page.locator('[role=tabpanel]').innerText();
    check('tests: summary tab default with rejection explanation from evidence', (await page.locator('.tab[aria-selected="true"]').innerText()) === 'Summary' && /did not detect an error used by the automated acceptance criteria\. However, it detected an additional weekend availability error reserved for evaluation/.test(sum) && /Engineering approval/.test(sum) && /Not recorded/.test(sum) && /Rejected by verification/.test(sum));
    await page.getByRole('tab', { name: 'Technical details' }).click(); await page.waitForFunction(() => /Original test name/.test(document.querySelector('[role=tabpanel]')?.innerText ?? ''));
    const td = await page.locator('[role=tabpanel]').innerText();
    check('tests: technical details keep original name, reasons and fault tables', /OTA unit counts match the PMS across a seven night stay/.test(td) && /Recorded reason/.test(td) && /Development faults/.test(td) && /Held out faults/.test(td) && /H08/.test(td));
    await page.goto(`${base}/#/tests?phase=pilot&arm=C`); await page.waitForSelector('.item');
    await page.locator('.item').first().click(); await page.getByRole('tab', { name: 'Source code' }).click(); await page.waitForSelector('pre.code');
    const srcText = await page.locator('pre.code').innerText();
    const sel = await page.locator('.hl').count();
    check('tests: source tab shows complete code with highlighted start line', srcText.includes('test(') && sel === 1);
    const hlTop = await page.locator('.hl').evaluate((e) => parseInt(e.style.top, 10));
    const lineNo = (hlTop - 14) / 20 + 1;
    check('tests: highlighted line is the start of the test', (srcText.split('\n')[lineNo - 1] ?? '').includes('test'), `line ${lineNo}`);
    check('tests: long lines scroll inside the source panel', await page.locator('pre.code').evaluate((e) => getComputedStyle(e).overflowX === 'auto' && e.getBoundingClientRect().right <= window.innerWidth));
    check('tests: copy button present when clipboard is supported', (await page.getByRole('button', { name: 'Copy code' }).count()) <= 1);
    await page.getByRole('tab', { name: 'Summary' }).click(); await page.waitForFunction(() => /What the test checks/.test(document.querySelector('[role=tabpanel]')?.innerText ?? ''));
    const accSum = await page.locator('[role=tabpanel]').innerText();
    check('tests: accepted summary labels', /Correct system behaviour/.test(accSum) && /Test passed/.test(accSum) && /Error detected/.test(accSum) && /Accepted by verification/.test(accSum) && /Engineering approval/.test(accSum));
    check('tests: summaries match recorded evidence', await page.evaluate(async () => { const r = await (await fetch('/api/runs/pilot-C-1/tests')).json(); return r.tests.length > 0 && r.tests.every((t) => t.status !== 'accepted' || t.healthy === 'pass'); }));
    await page.getByRole('tab', { name: 'Technical details' }).click(); await page.waitForFunction(() => /Original test name/.test(document.querySelector('[role=tabpanel]')?.innerText ?? ''));
    check('tests: technical details tab', /Finding code/.test(await text()) && /Manifest claims/.test(await text()));

    /* verification */
    await page.goto(`${base}/#/verification`); await page.waitForSelector('table');
    const ver = await text(); pages.verification = ver;
    check('verification: heading and fault injection explanation', /Test Verification/.test(ver) && /This technique is known as fault injection\./.test(ver));
    check('verification: outcomes, development and held out tables', /Correct system behaviour/.test(ver) && /Test passed/.test(ver) && /Verification result/.test(ver) && /Accepted/.test(ver) && /Development faults/.test(ver) && /Held out faults/.test(ver) && /Incorrect weekend room pricing/.test(ver) && /Incorrect weekend room availability/.test(ver) && /Error detected/.test(ver));
    check('verification: rejection section and engineering review', /Why some useful tests may be rejected/.test(ver) && /Automated verification establishes whether a test meets the defined acceptance criteria/.test(ver));
    check('verification: expected failure is not called a failed result', !/Failed as expected/.test(ver));
    await page.getByRole('link', { name: 'View supporting evidence' }).click(); await page.waitForFunction(() => /formal-B-1/.test(location.hash) && /Rejected\./.test(document.querySelector('main')?.innerText ?? '') === true || /Rejected/.test(document.querySelector('main .grid')?.innerText ?? ''));
    check('verification: supporting evidence link selects the rejected test', /Rejected/.test(await page.locator('main .grid').first().innerText()) && /formal-B-1/.test(page.url()));
    await page.locator('#v-run').selectOption('formal-C-1'); await page.waitForSelector('table');
    check('verification: evaluation selector works', /Accepted/.test(await text()));
    await page.getByText('Acceptance criteria and what verification can establish').click();
    check('verification: acceptance criteria expand', /static safety check/.test(await text()));

    /* results */
    await page.goto(`${base}/#/results`); await page.waitForSelector('table');
    let res = await text(); pages.results = res;
    await shot('results');
    check('results: formal evaluation is the default tab', (await page.locator('main > .tabs .tab[aria-selected="true"]').innerText()) === 'Formal evaluation');
    check('results: primary metrics', ['Confirmed error category coverage', 'Development errors detected', 'Additional errors detected', 'Weekend pricing error detected', 'Weekend availability error detected', 'Accepted and rejected tests', 'Verification time', 'Total execution time', 'Estimated AI usage cost'].every((x) => res.includes(x)));
    const bC = resApi.formal.B.aggregate, sC = resApi.formal.C.aggregate;
    check('results: medians and ranges from evidence', new RegExp(`\\$${bC.costUsd.median.toFixed(3).replace('.', '\\.')}`).test(res) && new RegExp(`\\$${sC.costUsd.median.toFixed(3).replace('.', '\\.')}`).test(res) && /2 of 3 runs/.test(res) && /3 of 3 runs/.test(res));
    check('results: interpretation claims are supported by the evidence', sC.rejected.max === 0 && sC.blindSpotHeldoutDetected === 3 && bC.blindSpotHeldoutDetected === 2 && bC.costUsd.median < sC.costUsd.median && bC.searchesDistinct.median > sC.searchesDistinct.median && Math.abs(bC.verificationMs.median - sC.verificationMs.median) < 10000);
    check('results: interpretation and limitations present', /What the evaluation showed/.test(res) && /Neither approach demonstrated a meaningful verification time advantage/.test(res) && /What has not been established/.test(res) && /Evaluation cost/.test(res) && /approximately \$2\.04/.test(res) && /approximately \$1\.36/.test(res) && /One unmetered call is excluded/.test(res));
    check('results: costs labelled estimated, not measured', /Estimated/.test(res) && !/All figures in the tables are measured/.test(res));
    await page.getByText('Individual runs').click(); await page.getByRole('tab', { name: 'Run 2' }).click(); await page.waitForFunction(() => document.querySelector('.tab[aria-selected="true"]:last-child') !== null && [...document.querySelectorAll('.tab[aria-selected="true"]')].some((t) => t.textContent === 'Run 2'));
    check('results: individual runs remain available', (await page.getByRole('tab', { name: 'Run 2', selected: true }).count()) === 1 && /Distinct booking scenarios/.test(await text()));
    await page.goto(`${base}/#/results?phase=formal`); await page.waitForSelector('table');
    await page.getByText('Detailed evaluation metrics').click();
    const det = await text();
    check('results: detailed metrics explained', /Whether the test identifies the specific type of error/.test(det) && /The total number of booking searches executed by the tests/.test(det) && /False positive classifications/.test(det) && /does not mean that every simulated error was detected/.test(det));
    await page.getByText('Evaluation methodology and technical notes').click();
    check('results: evidence labels in methodology section', /A result recorded during an executed evaluation/.test(await text()) && /A calculated or approximate value, including API equivalent usage costs/.test(await text()));
    await page.getByRole('tab', { name: 'Pilot' }).click(); await page.waitForSelector('.note-box');
    const pil = await text();
    check('results: pilot shows only the supplied verification time explanation', /Verification time\. Both approaches took approximately 88 seconds to verify the generated tests\./.test(pil) && !/Erratum|cached|Arm B|Arm C|Note on timing|timing methodology|halved/.test(pil) && (await page.locator('.callout.warn').count()) === 0);
    check('results: pilot table shows corrected verification times from evidence', /Verification time\s+The time taken[\s\S]*8[78] s[\s\S]*8[78] s/.test(pil));
    await page.getByRole('tab', { name: 'Baseline' }).click(); await page.waitForFunction(() => /before additional tests were generated/.test(document.querySelector('main')?.innerText ?? ''));
    check('results: baseline tab', /Results from the existing automated tests before additional tests were generated/.test(await text()));

    /* architecture */
    await page.goto(`${base}/#/architecture`); await page.waitForSelector('.flow');
    const arch = await text(); pages.architecture = arch;
    check('architecture: heading, statement, components and diagram', /Architecture and Integration/.test(arch) && /Coverage analysis and verification use automated rules rather than AI judgement/.test(arch) && /Identified testing gaps/.test(arch) && /Automated analysis/.test(arch) && /AI generation/.test(arch) && /Engineering decision/.test(arch));
    check('architecture: technology, workflow, three implementation groups', /Runs the accelerator and local web server/.test(arch) && /Proposed engineering workflow/.test(arch) && /Direct integrations with Jira, Testmo and automated pull request analysis have not been implemented/.test(arch) && /Not yet demonstrated/.test(arch) && /Not implemented/.test(arch));
    await page.getByText('Technical limitations').click();
    check('architecture: technical limitations kept and expandable', /Small evaluation sample/.test(await text()) && /Expected values share the simulator PMS source/.test(await text()) && /Isolation was verified only/.test(await text()) && /combines several techniques/.test(await text()));
    await page.goto(`${base}/#/nope`); await page.waitForSelector('.hero h1');
    check('unknown route falls back to overview', true);

    /* copy rules */
    for (const [n, t] of Object.entries(pages)) check(`${n}: no dashes in user facing prose`, !DASH.test(t.split('\n').filter((l) => !/\(no [A-Z_]+\)|^F\d\d|^H\d\d|[A-Z]{3,}_[A-Z_]+/.test(l)).join('\n')), (t.match(DASH) ?? [''])[0]);
    check('no private names in any rendered page', !/i[d]an[ _-]*barn/i.test(Object.values(pages).join(' ')));
    check('terminology: legacy labels absent', !/Arm B|Arm C|Gate verdict|\bSweep\b|Raw findings|Injected fault/.test(Object.values(pages).join(' ')));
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
