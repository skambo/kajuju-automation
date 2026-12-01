/* QE Accelerator local interface. Read only. Vanilla JavaScript, no dependencies.
   Every string from the server is inserted as text, never as HTML. */

const ICONS = {
  overview: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg>',
  coverage: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="2.5"/></svg>',
  tests: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M5.5 4 2 8l3.5 4M10.5 4 14 8l-3.5 4"/></svg>',
  verify: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 2 3 4v4c0 3 2 5 5 6 3-1 5-3 5-6V4z"/><path d="m6 8 1.5 1.5L10.5 6.5"/></svg>',
  results: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 13V8m5 5V3m5 10V6"/></svg>',
  walk: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 3h10v10H3z"/><path d="M6 6h4M6 9h4"/></svg>',
  arch: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="5.5" y="2" width="5" height="3.5" rx="1"/><rect x="1.5" y="10.5" width="5" height="3.5" rx="1"/><rect x="9.5" y="10.5" width="5" height="3.5" rx="1"/><path d="M8 5.5V8M4 10.5V8h8v2.5"/></svg>',
  check: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m3 8.5 3 3 7-7"/></svg>',
  arrow: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 8h10m-4-4 4 4-4 4"/></svg>',
};
const icon = (name) => { const t = document.createElement('template'); t.innerHTML = ICONS[name]; return t.content.firstChild; };

function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) { if (kid === null || kid === undefined || kid === false) continue; e.append(kid.nodeType ? kid : document.createTextNode(String(kid))); }
  return e;
}

const cache = new Map();
async function api(path) {
  if (!cache.has(path)) cache.set(path, fetch(path).then((r) => (r.ok ? (path.endsWith('/source') || path.includes('/source?') ? r.text() : r.json()) : null)).catch(() => null));
  return cache.get(path);
}

/* ---------- formatting ---------- */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dateLabel = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const stayLabel = (a, b) => { const [y, m, d1] = a.split('-').map(Number); const d2 = Number(b.split('-')[2]); return a.slice(0, 7) === b.slice(0, 7) ? `${d1} to ${d2} ${MONTHS[m - 1]} ${y}` : `${dateLabel(a)} to ${dateLabel(b)}`; };
const searchLabel = (key) => { const [a, b, n] = key.split('|'); return `${stayLabel(a, b)}, ${n} ${n === '1' ? 'adult' : 'adults'}`; };
const money = (n, d = 3) => (n === null || n === undefined ? 'Not recorded' : `$${Number(n).toFixed(d)}`);
const secs = (ms) => (ms === null || ms === undefined ? 'Not recorded' : `${Math.round(ms / 1000)} s`);
const kes = (n) => `KES ${Number(n).toLocaleString('en-US')}`;
const ratio = (n, of) => (n === null || n === undefined ? 'Not recorded' : `${n}/${of}`);
const unavailable = (text = 'Evidence unavailable for this run.') => h('div', { class: 'empty' }, text);
const badge = (kind, text) => h('span', { class: `badge ${kind}` }, text);
const statusBadge = (s) => (s === 'accepted' ? badge('ok', 'Accepted by gate') : s === 'rejected' ? badge('bad', 'Rejected by gate') : badge('neutral', 'Not scored'));
const tierBadge = (t) => badge(t === 'confirmed' ? 'ok' : t === 'inferred' ? 'warn' : 'bad', t[0].toUpperCase() + t.slice(1));
const runLabel = (r) => `${r.phase === 'pilot' ? 'Pilot' : 'Formal'}, ${r.armName.toLowerCase()}, run ${r.run}`;
const spread = (s, f) => (s.values.length ? (s.values.length === 1 ? f(s.median) : `${f(s.median)} (${f(s.min)} to ${f(s.max)})`) : 'Not recorded');

/* ---------- routing ---------- */
const NAV = [
  ['WORKSPACE', [['Overview', 'overview', 'overview'], ['Coverage & Gaps', 'coverage', 'coverage'], ['Generated Tests', 'tests', 'tests'], ['Verification', 'verification', 'verify']]],
  ['EVALUATION', [['Results', 'results', 'results'], ['Walkthrough', 'walkthrough', 'walk']]],
  ['ABOUT', [['Architecture', 'architecture', 'arch']]],
];
function route() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [view, qs] = raw.split('?');
  return { view: view || 'overview', q: new URLSearchParams(qs ?? '') };
}
const go = (view, q) => { const s = q ? new URLSearchParams(Object.entries(q).filter(([, v]) => v)).toString() : ''; location.hash = `#/${view}${s ? `?${s}` : ''}`; };
const link = (view, text, cls = 'btn', q) => h('a', { class: cls, href: `#/${view}${q ? `?${new URLSearchParams(q)}` : ''}` }, text);

function drawNav(view) {
  const nav = document.getElementById('nav');
  nav.replaceChildren();
  for (const [group, items] of NAV) {
    nav.append(h('div', { class: 'nav-group' }, group));
    for (const [label, id, ic] of items) nav.append(h('a', { class: 'nav-link', href: `#/${id}`, 'aria-current': view === id ? 'page' : false }, icon(ic), label));
  }
}

function select(label, id, options, value, onchange) {
  const s = h('select', { id, onchange: (e) => onchange(e.target.value) }, options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
  return h('label', { class: 'field', for: id }, label, s);
}
const header = (title, desc) => [h('h1', { class: 'page-title' }, title), desc ? h('p', { class: 'page-desc' }, desc) : null];
const section = (title, lead, ...kids) => h('section', { class: 'section' }, h('h2', null, title), lead ? h('p', { class: 'lead' }, lead) : null, ...kids);

/* ---------- shared pieces ---------- */
function faultTable(cells) {
  const row = (c) => h('tr', null,
    h('td', null, h('strong', null, c.short)),
    h('td', null, c.description ?? 'Description not available'),
    h('td', null, c.expected),
    h('td', null, c.observed),
    h('td', null, badge(c.ok ? 'ok' : c.class === 'miss' ? 'bad' : 'warn', c.class === 'specific-detect' ? 'Failed as expected: intended error detected' : c.result)));
  const part = (title, set, text) => {
    const rows = cells.filter((c) => c.set === set);
    return h('div', { class: 'section' }, h('h3', null, title), h('p', { class: 'muted small', style: false }, text),
      h('div', { class: 'table-wrap' }, h('table', null, h('thead', null, h('tr', null, ['Fault', 'Description', 'Expected', 'Observed', 'Result'].map((x) => h('th', null, x)))), h('tbody', null, rows.map(row)))));
  };
  return [
    part('Development faults', 'dev', 'Used to decide whether a candidate test meets the gate acceptance criteria.'),
    part('Held out faults', 'heldout', 'Additional scenarios used only to report how well accepted tests generalise. They never decide acceptance.'),
  ];
}

function codeBlock(text) {
  const wrap = h('div', null);
  const pre = h('pre', { class: 'code', tabindex: '0', 'aria-label': 'Test source code' }, h('code', null, text));
  const bar = h('div', { class: 'controls', style: false });
  if (navigator.clipboard) {
    const btn = h('button', { class: 'btn', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; } catch { btn.textContent = 'Copy not available'; } setTimeout(() => (btn.textContent = 'Copy code'), 1500); } }, 'Copy code');
    bar.append(btn);
    bar.className = 'actions';
  }
  wrap.append(bar, pre);
  return wrap;
}

/* ---------- overview ---------- */
async function overview(main) {
  const ov = await api('/api/overview');
  if (!ov) return main.append(unavailable('Evidence could not be loaded.'));
  const wt = ov.walkthrough;
  const c = wt.rerun?.tests?.find((t) => t.arm === 'C');
  const f = c?.findings?.[0];
  const adults = wt.tests?.C?.searches?.[0]?.split('|')[2];
  const fs = ov.formalSummary;
  main.append(
    h('section', { class: 'hero' },
      h('div', { class: 'eyebrow' }, 'QUALITY ENGINEERING ACCELERATOR'),
      h('h1', null, 'Improving test coverage and release confidence'),
      h('p', null, 'A quality engineering tool that helps teams identify gaps in their existing automated tests, develop additional tests where needed and verify their effectiveness before adding them to the test suite.'),
      h('div', { class: 'status-line' }, 'Working proof of concept · Evaluated in a synthetic integration environment'),
      h('div', { class: 'actions' }, link('walkthrough', 'Explore walkthrough', 'btn primary'), link('results', 'View evaluation results'))),
    h('section', { class: 'section' },
      h('div', { class: 'grid g4' },
        metric('Confirmed coverage', `${ov.baselineConfirmed}/${ov.totalCodes} → ${ov.afterConfirmed}/${ov.totalCodes}`, 'Defined error categories with confirmed test coverage.'),
        metric('Previously missed scenarios', String(ov.missedScenarios), 'Weekend pricing and availability errors.'),
        metric('Formal evaluation', `${ov.formalRuns} runs`, `${ov.formalPerArm} runs for each AI approach.`),
        metric('Recorded AI consumption', `$${ov.consumption.totalUsd.toFixed(2)}`, 'API equivalent cost of the recorded experiment.')),
      h('p', { class: 'note' }, 'Results relate to the selected synthetic test environment. Recorded AI consumption excludes one unmetered call and does not represent verified additional account charges.')),
    h('section', { class: 'section' }, h('div', { class: 'grid g2' },
      h('div', { class: 'card' }, h('div', { class: 'label' }, 'THE PROBLEM'), h('h3', null, "Identifying what isn't being tested"),
        h('p', null, 'Engineering teams invest significant time in writing, running and maintaining automated tests. However, passing tests do not necessarily mean that all important business scenarios have been covered.'),
        h('p', { class: 'muted', style: false }, 'Understanding what is missing, particularly in applications with complex business rules and multiple integrations, can be a time consuming manual exercise. As applications evolve, these gaps can lead to errors reaching production.')),
      h('div', { class: 'card' }, h('div', { class: 'label' }, 'THE SOLUTION'), h('h3', null, 'Making better use of existing test automation'),
        h('p', null, 'The Quality Engineering Accelerator examines existing tests against defined business rules and failure scenarios to identify gaps in coverage.'),
        h('p', null, 'It uses AI to develop additional tests for those gaps and independently checks whether the new tests can detect the intended errors.'),
        h('p', null, 'Engineers can then review the tests and supporting evidence before incorporating them into their existing automation suite.'),
        h('p', { class: 'muted' }, 'The objective is to reduce repetitive testing work, improve coverage and help teams make more informed decisions about software quality.')))),
    section('How it works', "The accelerator builds on an engineering team's existing tests, business requirements and automation tools.",
      h('div', { class: 'steps' }, [
        ['01', 'Assess existing coverage', 'Understand which defined business scenarios are already being tested.'],
        ['02', 'Identify gaps', 'Determine which scenarios are missing or have not been adequately verified.'],
        ['03', 'Develop tests', 'Use AI to create additional automated tests for the identified gaps.'],
        ['04', 'Verify effectiveness', 'Check that the new tests pass when the system works correctly and detect the intended errors when something goes wrong.'],
        ['05', 'Review and adopt', 'Provide engineers with the proposed tests and supporting evidence for review before adoption.'],
      ].map(([n, t, d], i) => h('div', { class: 'step' }, h('div', { class: 'num' }, n), h('h3', null, t), h('p', null, d), i < 4 ? h('span', { class: 'sr' }, 'then') : null))),
      h('p', { class: 'note' }, 'Engineers remain responsible for deciding which tests are appropriate for their application. The accelerator provides evidence to support that decision.')),
    section('See it in action', 'A missed pricing error in a simulated hotel booking integration.',
      f ? h('div', { class: 'grid g2' },
        h('div', { class: 'card' }, h('div', { class: 'label' }, 'THE SCENARIO'), h('h3', null, f.room), h('p', { class: 'muted' }, `Weekend stay · ${adults ?? 2} adults`),
          h('div', { class: 'grid g2', style: false }, h('div', { class: 'price ok' }, h('div', { class: 'label' }, 'Expected price'), h('div', { class: 'v' }, kes(f.expected))), h('div', { class: 'price bad' }, h('div', { class: 'label' }, 'Incorrect price'), h('div', { class: 'v' }, kes(f.actual)))),
          h('p', { class: 'note' }, `The existing weekend test searches for ${wt.weekend3?.adults ?? 3} adults. This room accommodates only ${wt.gtrMaxOccupancy ?? 2}, so the affected offer never appears in that search. The existing tests pass even though a pricing error exists.`)),
        h('div', { class: 'card' }, h('div', { class: 'label' }, 'WHAT THE ACCELERATOR DID'),
          h('ol', { class: 'list', style: false }, ['Identified that the existing tests missed the affected scenario.', 'Identified the missing weekend search for two adults.', 'Used AI to generate a targeted automated test.', 'Independently verified that the test passes when the price is correct and fails when the price is wrong.'].map((t, i) => h('li', null, h('span', { class: 'label' }, `0${i + 1}`), t))),
          h('p', null, h('strong', null, 'Gate verdict: '), badge(wt.tests?.C?.status === 'accepted' ? 'ok' : 'neutral', wt.tests?.C?.status === 'accepted' ? 'Accepted' : 'Not available')),
          h('p', { class: 'note' }, 'Gate acceptance confirms behaviour against the selected faults. Human approval remains a separate step.'),
          h('div', { class: 'actions' }, link('walkthrough', 'Explore full walkthrough', 'btn primary')))) : unavailable('Walkthrough evidence is not available.')),
    section('What has been demonstrated', 'The accelerator was evaluated using a simulated hotel booking integration.',
      h('div', { class: 'card' },
        h('ul', { class: 'list' }, [
          `Improved confirmed coverage from ${ov.baselineConfirmed} out of ${ov.totalCodes} defined error categories to ${ov.afterConfirmed} out of ${ov.totalCodes}.`,
          'Generated tests that detected previously missed pricing and availability errors.',
          'Independently verified AI generated tests against healthy and faulty system behaviour.',
          'Compared simple AI prompting with a more structured AI workflow.',
          'Produced reviewable evidence explaining why tests were accepted or rejected.',
        ].map((t) => h('li', null, icon('check'), t))),
        h('div', { class: 'callout neutral', style: false }, h('p', null, `The structured approach produced more consistent test designs across three formal runs. The simpler approach was less expensive and achieved comparable overall coverage. It exposed the held out weekend availability fault in ${fs.heldoutBlindSpot.B} of ${fs.heldoutBlindSpot.n} runs, compared with ${fs.heldoutBlindSpot.C} of ${fs.heldoutBlindSpot.n} for the structured approach.`), h('p', { class: 'small muted' }, 'Neither approach was demonstrated to discover gaps independently. Gap identification was performed by the deterministic analysis.')),
        h('div', { class: 'actions' }, link('results', 'View evaluation results')))),
    section('Built with existing engineering tools', null, h('p', { class: 'muted' }, 'Node.js · TypeScript · Playwright · Claude Code')),
    section('Benefits for engineering teams', 'The accelerator is designed to help engineering teams improve the effectiveness of their existing testing processes without unnecessarily increasing their workload.',
      h('div', { class: 'grid g2' }, [
        ['Less repetitive testing work', 'Reduce the manual effort involved in developing additional automated tests.'],
        ['Improved test coverage', 'Address missing coverage of important business rules and failure scenarios.'],
        ['Earlier defect detection', 'Help identify potential errors before they reach production.'],
        ['Better informed release decisions', 'Provide engineers with evidence of what has been tested and what remains unverified.'],
      ].map(([t, d]) => h('div', { class: 'card' }, h('h3', null, t), h('p', { class: 'muted small' }, d)))),
      h('p', { class: 'note' }, 'These are intended benefits. Engineering time savings, production impact and applicability across different products have yet to be measured.')),
    section('Current scope and limitations', null, h('div', { class: 'callout' },
      h('p', null, 'This is a working proof of concept, evaluated against a simulated integration rather than a live production system.'),
      h('p', { class: 'muted' }, 'Further work would be required to establish:'),
      h('ul', null, ['How easily it can be adapted to other applications.', 'How much engineering and review time it can save.', 'How it performs with larger, more complex test suites.', 'How it integrates with existing tools such as Jira, Testmo and CI/CD pipelines.'].map((t) => h('li', null, t))),
      h('p', null, 'The objective is not to replace quality engineers, but to give them better tools to make informed testing decisions.'))));
}
const metric = (label, value, desc) => h('div', { class: 'card metric' }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value), h('div', { class: 'desc' }, desc));

/* ---------- coverage ---------- */
async function coverage(main, q) {
  const cv = await api('/api/coverage');
  if (!cv) return main.append(...header('Coverage & Gaps'), unavailable('Coverage evidence is not available.'));
  const runId = q.get('run') ?? 'formal-C-1';
  const code = q.get('code') ?? cv.codes.find((c) => c.baseline.dev !== 'confirmed')?.code ?? cv.codes[0].code;
  const sel = cv.codes.find((c) => c.code === code) ?? cv.codes[0];
  const set = (k, v) => go('coverage', { run: runId, code, [k]: v });
  const row = (c) => {
    const after = c.byRun[runId]?.dev;
    return h('tr', { class: `click ${c.code === sel.code ? 'sel' : ''}`, tabindex: '0', onclick: () => set('code', c.code), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); set('code', c.code); } } },
      h('td', null, h('span', { class: 'inline-code' }, c.code)), h('td', null, tierBadge(c.baseline.dev)), h('td', null, after ? tierBadge(after) : badge('neutral', 'Not available')),
      h('td', null, !after ? '' : c.baseline.dev === after ? badge('neutral', 'Unchanged') : badge('ok', 'Improved')));
  };
  const blind = cv.blindSpot;
  const demo = cv.demonstrations.find((d) => d.fault?.startsWith('F08'));
  const runOpts = cv.runs.map((r) => [r.id, runLabel(r)]);
  main.append(...header('Coverage & Gaps', 'Understand which defined error scenarios are covered by existing tests and where additional testing is needed.'),
    h('div', { class: 'grid g4', style: false, id: 'cov-counts' }, metric('Confirmed', String(cv.counts.confirmed), `of ${cv.counts.total} error categories in the existing tests`), metric('Inferred', String(cv.counts.inferred), 'Detected only generically'), metric('Missing', String(cv.counts.missing), 'No existing test fails under such a fault')),
    h('div', { class: 'controls' }, select('Compare with run', 'run', runOpts, runId, (v) => set('run', v))),
    h('div', { class: 'table-wrap' }, h('table', null, h('thead', null, h('tr', null, ['Finding code', 'Existing tests', 'Selected run', 'Change'].map((x) => h('th', null, x)))), h('tbody', null, cv.codes.map(row)))),
    section('Selected finding', null, h('div', { class: 'grid g2' },
      h('div', { class: 'card' }, h('h3', null, sel.code), h('p', null, sel.text ?? 'Description not available.'),
        h('dl', { class: 'kv' },
          h('dt', null, 'Existing tests'), h('dd', null, tierBadge(sel.baseline.dev)),
          h('dt', null, 'Existing test behaviour'), h('dd', null, sel.baseline.confirmedBy.length || sel.baseline.inferredBy.length ? [...sel.baseline.confirmedBy.map((t) => `Confirmed by: ${t.test}`), ...sel.baseline.inferredBy.map((t) => `Detects it generically, never names the error: ${t.test}`)].map((t) => h('div', null, t)) : 'No existing test is affected.'),
          h('dt', null, 'Identified gap'), h('dd', null, sel.gap ? `${sel.gap.id}, ${sel.gap.kind.replaceAll('-', ' ')}` : 'No gap recorded: already confirmed.'),
          h('dt', null, 'Related faults'), h('dd', null, sel.faults.length ? sel.faults.map((f) => h('div', null, `${f.short} (${f.set === 'dev' ? 'development' : 'held out'}): ${f.description}`)) : 'None'))),
      h('div', { class: 'card' }, h('h3', null, 'Associated scenarios'),
        sel.gap ? Object.entries(sel.gap.searchesThatExposeIt).map(([f, ss]) => h('div', null, h('p', { class: 'small' }, h('strong', null, f.split('-')[0]), ' exposed by: ', ss.map(searchLabel).join('; ')))) : h('p', { class: 'muted small' }, 'No scenario gap recorded for this finding.'),
        h('div', { class: 'actions' }, link('tests', 'Related generated tests', 'btn', { phase: runId.split('-')[0], arm: runId.split('-')[1], run: runId.split('-')[2], code: sel.code }), link('verification', 'Verification evidence', 'btn', { run: runId }))))),
    section('Weekend occupancy blind spot', 'A practical example of coverage that looks complete but is not.',
      h('div', { class: 'callout warn' }, h('p', null, blind ? 'The contract weekend search is for three adults. The Garden Twin Room sleeps two, so it is never offered on that search. A fault that affects that room only on weekend stays cannot be seen by the existing tests, and the clean result is correct, not a checker defect. The missing search is a weekend stay for two adults.' : 'Blind spot evidence is not available.'),
        demo ? h('ul', null, demo.searches.map((s) => h('li', null, `${searchLabel(s.search)}: ${s.reading}`))) : null)),
    section('Coverage terminology', null, h('div', { class: 'grid g2' },
      h('div', { class: 'card' }, h('h3', null, 'Confirmed coverage'), h('p', { class: 'small muted' }, 'A test tagged with the error code fails under an injected fault that produces that error, and the independent model agrees. Detection and diagnosis are both demonstrated.')),
      h('div', { class: 'card' }, h('h3', null, 'Inferred coverage'), h('p', { class: 'small muted' }, 'A test fails under such a fault, but it never states which error it checks, so specific detection is not demonstrated.')),
      h('div', { class: 'card' }, h('h3', null, 'Missing coverage'), h('p', { class: 'small muted' }, 'No test fails under a fault that produces the error, so such an error would go undetected. Separately, a scenario can be unexercised: the affected offer is never requested by any test.')))));
}

/* ---------- generated tests ---------- */
async function tests(main, q) {
  const runs = (await api('/api/runs')) ?? [];
  const f = { phase: q.get('phase') ?? 'formal', arm: q.get('arm') ?? 'all', run: q.get('run') ?? 'all', status: q.get('status') ?? 'all', code: q.get('code') ?? 'all' };
  const set = (k, v) => go('tests', { ...Object.fromEntries(q), [k]: v, t: '' });
  const chosen = runs.filter((r) => (f.phase === 'all' || r.phase === f.phase) && (f.arm === 'all' || r.arm === f.arm) && (f.run === 'all' || String(r.run) === f.run));
  const loaded = await Promise.all(chosen.map(async (r) => ({ r, data: await api(`/api/runs/${r.id}/tests`) })));
  const all = loaded.flatMap(({ r, data }) => (data?.tests ?? []).map((t) => ({ ...t, runMeta: r, runKey: r.id, manifestAvailable: data.manifestAvailable })).concat((data?.staticRejected ?? []).map((s) => ({ key: `static:${s.file}`, file: s.file, title: `${s.file} (static check)`, status: 'rejected', reasons: s.reasons, covers: [], searches: [], searchCount: 0, cells: [], healthy: 'not run', humanReview: 'No human review recorded.', runMeta: r, runKey: r.id, manifest: undefined }))));
  const codes = [...new Set(all.flatMap((t) => t.covers))].sort();
  const shown = all.filter((t) => (f.status === 'all' || t.status === f.status) && (f.code === 'all' || t.covers.includes(f.code)));
  const id = (t) => `${t.runKey}|${t.file}|${t.key}`;
  const selected = shown.find((t) => id(t) === q.get('t')) ?? shown[0];
  const tab = q.get('tab') ?? 'source';
  main.append(...header('Generated Tests', 'Inspect AI generated candidate tests and the evidence supporting their acceptance or rejection.'),
    h('div', { class: 'controls' },
      select('Evaluation', 'f-phase', [['all', 'All'], ['pilot', 'Pilot'], ['formal', 'Formal']], f.phase, (v) => set('phase', v)),
      select('Approach', 'f-arm', [['all', 'All'], ['B', 'Simple prompt'], ['C', 'Structured workflow']], f.arm, (v) => set('arm', v)),
      select('Run', 'f-run', [['all', 'All'], ['1', '1'], ['2', '2'], ['3', '3']], f.run, (v) => set('run', v)),
      select('Status', 'f-status', [['all', 'All'], ['accepted', 'Accepted'], ['rejected', 'Rejected']], f.status, (v) => set('status', v)),
      select('Finding', 'f-code', [['all', 'All'], ...codes.map((c) => [c, c])], f.code, (v) => set('code', v))),
    h('p', { class: 'muted small' }, `${shown.length} tests shown from ${chosen.length} runs.`),
    shown.length ? h('div', { class: 'split' },
      h('div', { class: 'listbox', 'aria-label': 'Tests' }, shown.map((t) => h('button', { class: 'item', type: 'button', 'aria-current': t === selected ? 'true' : 'false', onclick: () => go('tests', { ...Object.fromEntries(q), t: id(t) }) },
        h('span', { class: 't' }, t.title.length > 90 ? `${t.title.slice(0, 90)}…` : t.title), h('span', { class: 'm' }, statusBadge(t.status), t.covers.map((c) => h('span', { class: 'inline-code' }, c)), h('span', null, `${runLabel(t.runMeta)}`))))),
      await testDetail(selected, tab, (k) => go('tests', { ...Object.fromEntries(q), t: id(selected), tab: k })))
      : unavailable('No tests match these filters.'));
}

async function testDetail(t, tab, setTab) {
  const tabs = h('div', { class: 'tabs', role: 'tablist' }, [['source', 'Source'], ['evidence', 'Evidence'], ['details', 'Details']].map(([k, l]) => h('button', { class: 'tab', role: 'tab', type: 'button', 'aria-selected': String(tab === k), onclick: () => setTab(k), onkeydown: (e) => { const order = ['source', 'evidence', 'details']; const i = order.indexOf(tab); if (e.key === 'ArrowRight') setTab(order[(i + 1) % 3]); if (e.key === 'ArrowLeft') setTab(order[(i + 2) % 3]); } }, l)));
  const body = h('div', { role: 'tabpanel' });
  if (tab === 'source') {
    const text = t.key.startsWith('static:') || !t.file ? null : await api(`/api/runs/${t.runKey}/source?file=${encodeURIComponent(t.file)}`);
    body.append(...(text ? [h('p', { class: 'small muted' }, `File ${t.file}. The selected test starts at line ${t.line ?? 'unknown'}. Rejected tests keep their source for review.`), codeBlock(text)] : [unavailable('Source unavailable for this run.')]));
  } else if (tab === 'evidence') {
    body.append(...(t.cells.length ? [h('p', null, h('strong', null, 'Healthy system: '), t.healthy === 'pass' ? badge('ok', 'Passed') : badge('bad', String(t.healthy))), t.reasons.length ? h('div', { class: 'callout warn' }, h('strong', null, 'Gate reasons: '), t.reasons.join('; ')) : null, ...faultTable(t.cells)].filter(Boolean) : [unavailable('Verification evidence unavailable for this test.')]));
  } else {
    body.append(h('dl', { class: 'kv' },
      h('dt', null, 'Test name'), h('dd', null, t.title),
      h('dt', null, 'Finding code'), h('dd', null, t.covers.length ? t.covers.join(', ') : 'None declared'),
      h('dt', null, 'Generation approach'), h('dd', null, t.runMeta.armName),
      h('dt', null, 'Evaluation run'), h('dd', null, runLabel(t.runMeta)),
      h('dt', null, 'Gate verdict'), h('dd', null, statusBadge(t.status)),
      h('dt', null, 'Gate reason'), h('dd', null, t.reasons.length ? t.reasons.join('; ') : t.status === 'accepted' ? 'All acceptance criteria met.' : 'Not recorded'),
      h('dt', null, 'Human review'), h('dd', null, t.humanReview),
      h('dt', null, 'Search requests'), h('dd', null, `${t.searchCount}${t.searchCount ? '' : ' (none recorded)'}`),
      h('dt', null, 'Searches'), h('dd', null, t.searches.length ? t.searches.map((s) => h('div', null, searchLabel(s))) : 'Not recorded'),
      h('dt', null, 'Manifest claims'), h('dd', null, t.manifest === undefined ? 'Evidence unavailable for this run.' : t.manifest === null ? 'No manifest claim matches this test.' : [h('div', null, `Gap: ${t.manifest.gapId}`), h('div', null, t.manifest.rationale)])));
  }
  return h('div', { class: 'card' }, h('h3', null, t.title), h('p', { class: 'small muted' }, `${t.covers.join(', ') || 'No code declared'} · ${t.runMeta.armName} · ${runLabel(t.runMeta)}`), h('p', null, statusBadge(t.status), ' ', badge('neutral', 'Human review: not inferred from gate result')), tabs, body);
}

/* ---------- verification ---------- */
async function verification(main, q) {
  const runs = (await api('/api/runs')) ?? [];
  const runId = q.get('run') ?? 'pilot-C-1';
  const v = await api(`/api/runs/${runId}/verification`);
  const gen = v?.tests ?? [];
  const def = gen.find((t) => t.status === 'accepted' && t.cells.some((c) => c.short === 'F08' && c.class === 'specific-detect'))?.key ?? gen[0]?.key;
  const t = gen.find((x) => x.key === (q.get('test') ?? def)) ?? gen[0];
  const ex = await api('/api/runs/formal-B-1/verification');
  main.append(...header('Independent Verification', 'See how candidate tests behave when the system is working correctly and when known errors are deliberately introduced.'),
    h('div', { class: 'callout info' }, h('p', null, 'A useful test should pass when the system behaves correctly and detect the error it is intended to catch.'), h('p', { class: 'small' }, 'The accelerator checks candidate tests against a healthy simulator and selected injected faults before accepting them.')),
    h('div', { class: 'controls' },
      select('Select run', 'v-run', runs.map((r) => [r.id, runLabel(r)]), runId, (x) => go('verification', { run: x })),
      select('Select test', 'v-test', gen.map((x) => [x.key, `${x.title.length > 70 ? `${x.title.slice(0, 70)}…` : x.title} (${x.status})`]), t?.key, (x) => go('verification', { run: runId, test: x }))),
    ...(t ? [
      h('div', { class: 'grid g2' }, h('div', { class: 'card' }, h('div', { class: 'label' }, 'HEALTHY SYSTEM'), h('h3', null, t.healthy === 'pass' ? 'Passed' : String(t.healthy))), h('div', { class: 'card' }, h('div', { class: 'label' }, 'GATE VERDICT'), h('h3', null, t.status === 'accepted' ? 'Accepted' : t.status === 'rejected' ? 'Rejected' : 'Not scored'), t.reasons.length ? h('p', { class: 'small muted' }, t.reasons.join('; ')) : null)),
      h('p', { class: 'note' }, 'Reading the tables: an injected fault that makes a test fail is a successful verification when the test is meant to catch it. The result column says what happened, not whether the test is broken.'),
      ...faultTable(t.cells)] : [unavailable('No generated tests are recorded for this run.')]),
    section('Gate decision and supporting evidence', null, h('div', { class: 'card' },
      h('p', null, 'A candidate is accepted only if it passes the static safety check, passes against the healthy simulator, sends at least one search, is not a duplicate, fails by assertion under a development fault that produces its error, and passes under every development fault that does not.'),
      ex?.h08Example ? h('div', { class: 'callout warn' }, h('p', null, `A candidate test ("${ex.h08Example.title}") could detect the held out weekend availability fault but was rejected because it did not detect a development fault.`), h('p', { class: 'small' }, 'This shows that the current gate may reject tests that would be useful against other scenarios.')) : null)),
    section('What the gate can and cannot establish', null, h('div', { class: 'grid g2' },
      h('div', { class: 'card' }, h('h3', null, 'It can establish'), h('ul', null, ['The test passes on a healthy simulator.', 'The test fails, by assertion, under the selected faults it is meant to catch.', 'It does not fail for unrelated faults.', 'Results are reproducible from saved evidence.'].map((x) => h('li', null, x)))),
      h('div', { class: 'card' }, h('h3', null, 'It cannot establish'), h('ul', null, ['Comprehensive coverage.', 'Maintainability or readability.', 'Correctness of the source data.', 'Production readiness.'].map((x) => h('li', null, x)))))));
}

/* ---------- results ---------- */
function resultRows() {
  const rowsDef = () => [
    ['Confirmed finding code coverage', (r) => `${r.confirmedDev}/7 development, ${r.confirmedHeldout}/7 held out`],
    ['Development fault detection', (r) => `${r.devDetected}/${r.faultsPerSet}`],
    ['Held out fault detection', (r) => `${r.heldoutDetected}/${r.faultsPerSet}`],
    ['Fault diagnosis, development / held out', (r) => `${r.devDiagnosed}/${r.faultsPerSet} and ${r.heldoutDiagnosed}/${r.faultsPerSet}`],
    ['Accepted tests', (r) => r.accepted], ['Rejected tests', (r) => r.rejected],
    ['Weekend scenario coverage (held out fault)', (r) => (r.blindSpot.heldout.every((x) => x.detected) ? 'Exposed' : 'Missed')],
    ['Search requests sent', (r) => r.searchesSent], ['Distinct searches', (r) => r.searchesDistinct], ['Lines of accepted test code', (r) => r.acceptedLines],
    ['Generation time', (r) => secs(r.generationMs)], ['Verification time', (r) => secs(r.verificationMs)], ['End to end time', (r) => secs(r.endToEndMs)],
    ['Output tokens', (r) => (r.outputTokens ?? 'Not recorded').toLocaleString?.() ?? r.outputTokens], ['API equivalent cost', (r) => money(r.costUsd)],
  ];
  return rowsDef;
}
function baselineCol(b) {
  return [`${b.confirmedDev}/7 development, ${b.confirmedHeldout}/7 held out`, `${b.devDetected}/${b.faultsPerSet}`, `${b.heldoutDetected}/${b.faultsPerSet}`, `${b.devDiagnosed}/${b.faultsPerSet} and ${b.heldoutDiagnosed}/${b.faultsPerSet}`, 'Not applicable', 'Not applicable', 'Not exercised', 'Not applicable', 'Not applicable', 'Not applicable', 'Not applicable', secs(b.existingSweepMs), 'Not applicable', 'Not applicable', '$0'];
}
async function results(main, q) {
  const res = await api('/api/results');
  if (!res) return main.append(...header('Evaluation Results'), unavailable('Results are not available.'));
  const phase = q.get('phase') ?? 'formal';
  const tabs = h('div', { class: 'tabs', role: 'tablist' }, [['baseline', 'Baseline'], ['pilot', 'Pilot'], ['formal', 'Formal evaluation']].map(([k, l]) => h('button', { class: 'tab', role: 'tab', type: 'button', 'aria-selected': String(phase === k), onclick: () => go('results', { phase: k }) }, l)));
  const defs = resultRows();
  const defsList = defs();
  const base = baselineCol(res.baseline);
  const body = [];
  if (phase === 'baseline') {
    body.push(h('p', { class: 'muted' }, 'Existing automation only. No AI involved. Measured by the deterministic pipeline.'), table(['Metric', 'Baseline'], defsList.map(([l], i) => [l, base[i]])));
  } else if (phase === 'pilot') {
    const b = res.pilot.B.runs[0], c = res.pilot.C.runs[0];
    body.push(h('div', { class: 'callout warn' }, 'Pilot: one run per approach. Kept separate from the formal evaluation. ', res.erratum ?? ''),
      table(['Metric', 'Baseline', 'Simple', 'Structured'], defsList.map(([l, f], i) => [l, base[i], b ? f(b) : 'Not recorded', c ? f(c) : 'Not recorded'])));
  } else {
    const a = res.formal.B.aggregate, s = res.formal.C.aggregate;
    const fmt = { n: (x) => String(x), ms: secs, usd: money, tok: (x) => Number(x).toLocaleString('en-US') };
    const med = (key, f) => [spread(a[key], f), spread(s[key], f)];
    const rows = [
      ['Confirmed coverage, development (of 7)', ...med('confirmedDev', fmt.n)], ['Confirmed coverage, held out (of 7)', ...med('confirmedHeldout', fmt.n)],
      ['Development fault detection (of 8)', ...med('devDetected', fmt.n)], ['Development fault diagnosis (of 8)', ...med('devDiagnosed', fmt.n)],
      ['Held out fault detection (of 8)', ...med('heldoutDetected', fmt.n)], ['Held out fault diagnosis (of 8)', ...med('heldoutDiagnosed', fmt.n)],
      ['Weekend held out fault exposed', `${a.blindSpotHeldoutDetected} of ${res.formal.B.n} runs`, `${s.blindSpotHeldoutDetected} of ${res.formal.C.n} runs`],
      ['Accepted tests', ...med('accepted', fmt.n)], ['Rejected tests', ...med('rejected', fmt.n)],
      ['Search requests sent', ...med('searchesSent', fmt.n)], ['Distinct searches', ...med('searchesDistinct', fmt.n)], ['Lines of accepted test code', ...med('acceptedLines', fmt.n)],
      ['Generation time', ...med('generationMs', fmt.ms)], ['Verification time', ...med('verificationMs', fmt.ms)], ['End to end time', ...med('endToEndMs', fmt.ms)],
      ['Output tokens', ...med('outputTokens', fmt.tok)], ['API equivalent cost', ...med('costUsd', fmt.usd)],
    ];
    const runNo = Number(q.get('runno') ?? 0);
    const runTabs = h('div', { class: 'tabs', role: 'tablist' }, [0, 1, 2].map((i) => h('button', { class: 'tab', role: 'tab', type: 'button', 'aria-selected': String(runNo === i), onclick: () => go('results', { phase: 'formal', runno: String(i) }) }, `Run ${i + 1}`)));
    const rb = res.formal.B.runs[runNo], rc = res.formal.C.runs[runNo];
    body.push(
      h('div', { class: 'grid g2' }, h('div', { class: 'card metric' }, h('div', { class: 'label' }, 'SIMPLE APPROACH'), h('div', { class: 'label' }, 'Median cost'), h('div', { class: 'value' }, money(a.costUsd.median))), h('div', { class: 'card metric' }, h('div', { class: 'label' }, 'STRUCTURED APPROACH'), h('div', { class: 'label' }, 'Median cost'), h('div', { class: 'value' }, money(s.costUsd.median)))),
      h('h3', { class: 'section' }, 'Median and range across three runs'), table(['Metric', 'Baseline', 'Simple', 'Structured'], rows.map((r) => [r[0], baseFor(r[0], res.baseline), r[1], r[2]])),
      h('h3', { class: 'section' }, 'Individual runs'), runTabs,
      rb && rc ? table(['Metric', 'Simple', 'Structured'], defsList.map(([l, f]) => [l, f(rb), f(rc)])) : unavailable('Run not recorded.'));
  }
  main.append(...header('Evaluation Results', 'Compare existing automation with simple AI assisted generation and a structured AI workflow.'), tabs, ...body,
    h('div', { class: 'section' }, h('h2', null, 'What the results mean'),
      h('div', { class: 'card' }, ['Both AI approaches improved confirmed test coverage and detected the selected development faults.', `The structured approach produced more consistent test designs and had no rejected tests across the three formal runs. It also detected the held out weekend availability fault in all three runs, compared with ${res.formal.B.aggregate.blindSpotHeldoutDetected} of ${res.formal.B.n} runs for the simpler approach.`, 'The simpler approach was less expensive and explored a broader range of search scenarios.', 'The structured approach did not demonstrate shorter verification times during the formal evaluation.', 'These results are based on a small number of runs and do not establish that either approach is universally superior.'].map((t) => h('p', null, t)))),
    h('div', { class: 'section' }, h('h2', null, 'Corrections and limitations'),
      h('div', { class: 'callout warn' }, h('p', null, h('strong', null, 'Pilot timing erratum. ')), h('p', null, 'The original pilot timing comparison was affected by reuse of cached baseline results, so it overstated a difference. Verification time is now the sweep of the generated tests only, and it was equal in the pilot.'), res.erratum ? h('p', { class: 'small muted' }, res.erratum) : null),
      h('div', { class: 'card' }, h('h3', null, 'How to read the labels'), h('p', { class: 'small' }, h('strong', null, 'Measured: '), 'recorded by an executed run in this evaluation. ', h('strong', null, 'Estimated: '), 'calculated or approximated. ', h('strong', null, 'Hypothesis: '), 'not demonstrated.'),
        h('p', { class: 'small muted' }, 'All figures in the tables are measured. Cost is an API equivalent estimate from the CLI. Productivity, maintenance and human review savings were not measured. Whether the matrix, the skill or the manifest drives the structured consistency is a hypothesis, because the structured approach bundles several techniques.'),
        res.consumption ? h('p', { class: 'small muted' }, `Recorded consumption: $${res.consumption.totalUsd.toFixed(2)} in total, of which formal evaluation $${res.consumption.formalUsd.toFixed(2)}. ${res.consumption.note}`) : null)));
}
function baseFor(label, b) {
  if (label.startsWith('Confirmed coverage, development')) return `${b.confirmedDev}`;
  if (label.startsWith('Confirmed coverage, held')) return `${b.confirmedHeldout}`;
  if (label === 'Development fault detection (of 8)') return `${b.devDetected}`;
  if (label === 'Held out fault detection (of 8)') return `${b.heldoutDetected}`;
  if (label === 'Development fault diagnosis (of 8)') return `${b.devDiagnosed}`;
  if (label === 'Held out fault diagnosis (of 8)') return `${b.heldoutDiagnosed}`;
  if (label.startsWith('Weekend')) return 'Not exercised';
  if (label === 'API equivalent cost') return '$0';
  return 'Not applicable';
}
function table(heads, rows) {
  return h('div', { class: 'table-wrap' }, h('table', null, h('thead', null, h('tr', null, heads.map((x) => h('th', null, x)))), h('tbody', null, rows.map((r) => h('tr', null, r.map((c, i) => h('td', null, i === 0 ? h('strong', null, c) : c)))))));
}

/* ---------- walkthrough ---------- */
async function walkthrough(main, q) {
  const w = await api('/api/walkthrough');
  if (!w) return main.append(...header('From Missed Error to Verified Test'), unavailable('Walkthrough evidence is not available.'));
  const approach = q.get('approach') ?? 'C';
  const t = w.tests?.[approach];
  const rr = w.rerun?.tests?.find((x) => x.arm === approach);
  const src = t ? await api(`/api/runs/${t.run}/source?file=${encodeURIComponent(t.file)}`) : null;
  const f = rr?.findings?.[0];
  const step = (n, title, ...kids) => h('div', { class: 'card' }, h('div', { class: 'stepcard' }, h('div', { class: 'stepno' }, n), h('div', null, h('h3', null, title), ...kids)));
  const wk = w.weekend3;
  const gate = t?.cells ?? [];
  main.append(...header('From Missed Error to Verified Test', 'Follow a real testing gap through the accelerator workflow in the synthetic Example Lodge environment.'),
    h('div', { class: 'grid', style: false, id: 'wt' },
      step('01', 'Business requirement', h('p', null, 'Booking offers should display the correct price for the selected room, dates, occupancy and rate plan.'),
        w.contract ? h('p', { class: 'small muted' }, `Source: the approved contract lists ${w.contract.rooms.map((r) => `${r.name} (up to ${r.maxOccupancy} adults)`).join(' and ')}, and ${w.contract.searches.length} searches: ${w.contract.searches.map((s) => `${stayLabel(s.checkIn, s.checkOut)} for ${s.adults} adults`).join(' and ')}.`) : unavailable('Contract summary unavailable.')),
      step('02', 'Existing coverage', h('p', null, `The existing weekend test searches for ${wk?.adults ?? 3} adults.`), h('p', null, `The Garden Twin Room accommodates only ${w.gtrMaxOccupancy ?? 2} adults.`),
        h('div', { class: 'callout warn' }, 'Consequently, the affected room is excluded from the search and its incorrect price remains undetected.', w.existingWeekendF08Class ? h('div', { class: 'small' }, `Gate record for the existing weekend test under the weekend price fault: ${w.existingWeekendF08Class === 'correct-pass' ? 'passes, as the independent model also predicts' : w.existingWeekendF08Class}.`) : null),
        w.fault ? h('p', { class: 'small muted' }, `Injected fault ${w.fault.short}: ${w.fault.description}`) : null),
      step('03', 'Identified gap', h('p', null, 'The coverage analysis identifies the missing weekend search for two adults.'), w.blindSpot ? h('p', { class: 'small muted' }, `Recorded as ${w.blindSpot.id}.`) : null),
      step('04', 'AI generated test',
        h('div', { class: 'tabs', role: 'tablist' }, [['B', 'Simple approach'], ['C', 'Structured approach']].map(([k, l]) => h('button', { class: 'tab', role: 'tab', type: 'button', 'aria-selected': String(approach === k), onclick: () => go('walkthrough', { approach: k }) }, l))),
        h('p', null, 'AI generates a candidate test that exercises the missing scenario and checks for a pricing mismatch.'),
        t ? [h('p', { class: 'small muted' }, `Pilot run, ${t.searchCount} ${t.searchCount === 1 ? 'search' : 'searches'}. ${approach === 'B' ? 'The simple approach loops over a list of searches that includes the weekend search for two adults and prints readable findings.' : 'The structured approach adds a dedicated test for the weekend search for two adults and asserts on the raw findings.'} Fewer lines do not mean easier maintenance.`), src ? codeBlock(src) : unavailable('Source unavailable.')] : unavailable()),
      step('05', 'Independent verification', f ? h('div', { class: 'grid g2' },
        h('div', { class: 'card' }, h('div', { class: 'label' }, 'HEALTHY SIMULATOR'), h('p', null, `Expected price: ${kes(f.expected)}`), h('p', null, `Actual price: ${kes(f.expected)}`), h('p', null, badge(rr.healthy === 'passed' ? 'ok' : 'bad', rr.healthy === 'passed' ? 'Test passes' : rr.healthy)), h('p', { class: 'small muted' }, 'The healthy price is inferred: the test asserts no price mismatch and it passed.')),
        h('div', { class: 'card' }, h('div', { class: 'label' }, 'FAULT INJECTED SIMULATOR'), h('p', null, `Expected price: ${kes(f.expected)}`), h('p', null, h('span', { class: 'badge bad' }, `Actual price: ${kes(f.actual)}`)), h('p', null, 'Pricing mismatch detected.'), h('p', null, badge('ok', rr.underFault === 'failed' ? 'Test fails as expected' : rr.underFault))))
        : unavailable('Re run evidence unavailable.'), rr && rr.findings.length > 1 ? h('p', { class: 'small muted' }, `This approach checks ${rr.findings.length} weekend searches, and the same fault is detected in each: ${rr.findings.map((x) => `${stayLabel(x.checkIn, x.checkOut)} (${kes(x.actual)} against ${kes(x.expected)})`).join('; ')}.`) : null),
      step('06', 'Gate decision', t ? [h('p', null, 'The gate accepts the candidate because it demonstrates the intended behaviour against the selected fault conditions. ', statusBadge(t.status)),
        h('p', { class: 'small muted' }, `Faults where this test fails as intended: ${gate.filter((c) => c.class === 'specific-detect').map((c) => c.short).join(', ')}. It passes under the other ${gate.filter((c) => c.class === 'correct-pass').length} faults, which produce different errors.`),
        h('div', { class: 'callout neutral' }, 'Gate acceptance confirms behaviour against the selected faults. It does not establish comprehensive test quality or production readiness.'),
        h('div', { class: 'actions' }, link('verification', 'Open the full verification table', 'btn', { run: t.run }))] : unavailable()),
      step('07', 'Engineering review', h('p', null, 'An engineer should still assess whether:'), h('ul', null, ['The assertions are meaningful.', 'The expected values are appropriate.', 'The test is readable and maintainable.', 'Additional boundary scenarios are required.', 'The test belongs in the existing automation suite.'].map((x) => h('li', null, x))),
        h('p', { class: 'muted' }, 'The accelerator provides evidence to support the engineering decision. It does not replace that decision.'))));
}

/* ---------- architecture ---------- */
function node(title, sub, tag) { return h('div', { class: 'node' }, h('strong', null, title), sub ? h('div', { class: 'small muted' }, sub) : null, h('div', { class: 'tag' }, badge(tag === 'ai' ? 'info' : tag === 'human' ? 'warn' : 'neutral', tag === 'ai' ? 'AI assisted' : tag === 'human' ? 'Human judgement' : 'Deterministic'))); }
async function architecture(main) {
  const conn = () => h('div', { class: 'conn', 'aria-hidden': 'true' });
  main.append(...header('How the Accelerator Is Built', 'A lightweight architecture that separates quality analysis, AI generation, independent verification and human judgement.'),
    h('div', { class: 'section' }, h('div', { class: 'flow' },
      node('Project adapter', 'Rules, tests, fault model', 'det'), conn(), node('Coverage analysis', 'Which scenarios are confirmed, inferred or missing', 'det'), conn(), node('Identified testing gaps', null, 'det'), conn(),
      h('div', { class: 'row2' }, node('Simple prompt', 'Single prompt generation', 'ai'), node('Structured AI', 'Matrix, skill, manifest, retries', 'ai')), conn(),
      node('Independent gate', 'Static check, healthy run, injected faults', 'det'), conn(), node('Evidence and results', 'Structured JSON', 'det'), conn(), node('Read only interface and engineering review', 'This application', 'human'))),
    section('Technology stack', null, table(['Component', 'Purpose'], [['Node.js', 'Accelerator orchestration and local web server.'], ['TypeScript', 'Test implementation, business rules and simulator.'], ['Playwright', 'Automated test execution and assertions.'], ['Claude Code', 'AI assisted candidate test generation.'], ['JSON', 'Structured coverage, fault definitions and verification evidence.'], ['Git', 'Version control and traceability.'], ['HTML, CSS and JavaScript', 'Local evidence exploration interface.']])),
    section('How it could fit into an engineering team', null, h('div', { class: 'callout warn' }, h('strong', null, 'Proposed integration workflow. Not currently implemented.')),
      h('div', { class: 'flow section' }, h('div', { class: 'row2' }, h('div', { class: 'node' }, 'Jira and requirements'), h('div', { class: 'node' }, 'Git and existing tests')), conn(), h('div', { class: 'node' }, h('strong', null, 'QE Accelerator')), conn(), h('div', { class: 'node' }, 'Verified test candidates'), conn(), h('div', { class: 'node' }, 'Engineering review and pull request'), conn(), h('div', { class: 'row2' }, h('div', { class: 'node' }, 'CI/CD'), h('div', { class: 'node' }, 'Testmo'))),
      h('p', { class: 'note' }, 'The accelerator is intended to complement existing engineering infrastructure. An engineering team would define relevant business rules, failure scenarios and expected outcomes, adapt the project interface and use the resulting evidence to review proposed tests. Accepted tests could subsequently become part of the team existing automation suite.')),
    section('Implementation status', null, table(['Capability', 'Status'], [['Coverage analysis', 'Implemented'], ['AI assisted test generation', 'Implemented'], ['Independent verification', 'Implemented'], ['Structured quality evidence', 'Implemented'], ['Synthetic integration adapter', 'Implemented'], ['Local evidence interface', 'Implemented, this application'], ['Jira integration', 'Not implemented'], ['Testmo integration', 'Not implemented'], ['Automated pull request analysis', 'Not implemented'], ['Validation against another product', 'Not demonstrated']]),
      h('p', { class: 'note' }, 'The accelerator cannot analyse arbitrary repositories without project specific adaptation.')),
    section('Limitations', null, h('div', { class: 'card' }, h('ul', null, ['Evaluation against a simulated system.', 'Small evaluation sample.', 'Expected values share the simulator PMS source.', 'Limited fault model.', 'Gate acceptance shows behaviour against selected faults, not comprehensive quality.', 'Isolation was verified only for selected behaviours and synthetic decoys.', 'No measured human productivity or review time savings.', 'Reusability outside the existing adapter remains unverified.'].map((x) => h('li', null, x))))));
}

/* ---------- render ---------- */
const VIEWS = { overview, coverage, tests, verification, results, walkthrough, architecture };
const TITLES = { overview: 'Overview', coverage: 'Coverage & Gaps', tests: 'Generated Tests', verification: 'Verification', results: 'Results', walkthrough: 'Walkthrough', architecture: 'Architecture' };
let lastView = null;
async function render() {
  const { view, q } = route();
  const name = VIEWS[view] ? view : 'overview';
  const y = lastView === name ? window.scrollY : 0;
  drawNav(name);
  document.title = `${TITLES[name]} · QE Accelerator`;
  const main = document.getElementById('main');
  main.replaceChildren();
  try { await VIEWS[name](main, q); } catch (e) { console.error(e); main.replaceChildren(unavailable("This view could not be loaded.")); }
  lastView = name;
  window.scrollTo(0, y);
}
window.addEventListener('hashchange', render);
render();
