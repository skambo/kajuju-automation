#!/usr/bin/env node
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deriveGaps, renderSummary, toEvidence } from './core/evidence.mjs';
import { checkProtected, loadAdapter, loadFaults, protectedHashes, runGate, runProbe } from './core/gate.mjs';
import { hashPaths, readJson, run, sha256, writeJson } from './core/util.mjs';

/**
 * qe-accelerator CLI. The deterministic commands need no AI and no network:
 *   preflight   check oracle vs contract and hand-written fault expectations vs impact model vs checker
 *   freeze      write the frozen manifest (hashes of every protected file and fault registry)
 *   analyse     run the baseline (existing tests), write matrix, gaps, evidence, summary
 *   gate        verify a directory of draft specs with the independent gate
 *   selftest    prove the gate itself accepts good drafts and rejects bad ones
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cfg = loadAdapter(ROOT);
const EVAL = resolve(ROOT, 'qe-accelerator/evaluation');
const FROZEN = join(EVAL, 'frozen/manifest.json');
const arg = (name, d) => { const i = process.argv.indexOf(`--${name}`); return i > -1 ? process.argv[i + 1] : d; };
const cmd = process.argv[2];
const scratch = () => mkdtempSync(join(process.env.QE_TMP ?? tmpdir(), 'qe-gate-'));
const versions = () => ({ node: process.version, playwright: run('npx', ['playwright', '--version'], { cwd: ROOT }).stdout.trim(), gitCommit: run('git', ['rev-parse', 'HEAD'], { cwd: ROOT }).stdout.trim() });

function privacyScan(paths) {
  const pats = cfg.forbiddenPatterns.map((p) => new RegExp(p, 'i'));
  const hits = [];
  for (const p of paths) if (existsSync(p) && pats.some((r) => r.test(readFileSync(p, 'utf8')))) hits.push(p);
  return hits;
}

function preflight() {
  const tmp = scratch();
  const faults = loadFaults(ROOT, cfg);
  const { probe, cell } = runProbe(ROOT, cfg, faults, cfg.candidateSearches, tmp);
  const problems = [];
  if (!probe.oracleMatchesContract) problems.push({ kind: 'oracle-vs-contract', searches: probe.oracleMismatches });
  const byId = Object.fromEntries(faults.map((f) => [f.id, f]));
  const contract = readJson(resolve(ROOT, cfg.contract));
  for (const c of probe.cells) {
    if (c.fault === 'healthy') { if (c.checker.length) problems.push({ kind: 'healthy-not-clean', cell: c }); continue; }
    if (JSON.stringify(c.model) !== JSON.stringify(c.checker)) problems.push({ kind: 'model-vs-checker', fault: c.fault, search: c.search, model: c.model, checker: c.checker });
    const s = contract.searches.find((x) => `${x.checkIn}|${x.checkOut}|${x.adults}` === c.search);
    if (s) {
      const hand = byId[c.fault].expected[s.id];
      if (JSON.stringify(hand) !== JSON.stringify(c.model)) problems.push({ kind: 'hand-vs-model', fault: c.fault, search: s.id, hand, model: c.model });
    }
  }
  const out = { schema: 'qe-accelerator/preflight@1', ok: problems.length === 0, faults: faults.length, cells: probe.cells.length, problems, cells_detail: probe.cells };
  writeJson(join(EVAL, 'frozen/preflight.json'), out);
  console.log(`preflight: ${out.ok ? 'OK' : 'PROBLEMS'}; ${faults.length} faults x ${cfg.candidateSearches.length} searches; oracle matches contract: ${probe.oracleMatchesContract}; problems: ${problems.length}`);
  if (!out.ok) console.log(JSON.stringify(problems, null, 2));
  return out.ok;
}

function freeze() {
  if (!preflight()) { console.error('Refusing to freeze: preflight reported problems.'); process.exit(1); }
  const manifest = {
    schema: 'qe-accelerator/frozen-manifest@1',
    frozenAt: new Date().toISOString(),
    ...versions(),
    note: 'Fault definitions, expected outcomes, gate logic and acceptance rules are frozen by these hashes. Generation must not start before this file is committed.',
    acceptanceRules: [
      'static check passes (allowlisted imports, no process/fs/network/eval, no skip/fixme/fail/only, non-trivial expect)',
      'has @covers:<CODE> with a code from the contract',
      'passes on healthy and sent at least one search to the simulator',
      'not a duplicate of an existing or already accepted test',
      'fails with an assertion (not an error) under at least one DEV fault whose independently modelled codes include a covered code',
      'passes under every DEV fault that does not produce a covered code (specificity), and never errors or is skipped',
      'does not pass under a DEV fault that produces a covered code on its searches',
      'held-out faults are never used for acceptance, only for reporting',
    ],
    protectedHashes: protectedHashes(ROOT, cfg),
    faultSetHashes: Object.fromEntries(Object.entries(cfg.faultRegistries).map(([k, p]) => [k, sha256(readFileSync(resolve(ROOT, p)))])),
  };
  writeJson(FROZEN, manifest);
  console.log(`frozen: ${Object.keys(manifest.protectedHashes).length} protected files hashed -> ${FROZEN}`);
}

function analyse() {
  const tmp = scratch();
  const empty = join(tmp, 'empty'); mkdirSync(empty);
  const result = runGate(ROOT, cfg, { srcDir: empty, arm: 'A', runId: 'baseline', tmp, frozenPath: FROZEN });
  const faults = loadFaults(ROOT, cfg);
  const cell = result._internal.cell;
  const gaps = deriveGaps(result, cfg, faults, cell);
  const outDir = join(EVAL, 'baseline');
  // Named demonstration of the weekend-3-adults observation: a passing search is not a defect.
  const demoIds = ['F01-unmapped-gtr-bb', 'F08-weekend-price-gtr-ro'];
  gaps.demonstrations = demoIds.map((id) => {
    const f = faults.find((x) => x.id === id);
    const op = f.ops[0];
    const affected = op.ratePlan ? `${op.room}/${op.ratePlan}` : op.room;
    return {
      fault: id, affectedOffer: affected,
      searches: Object.values(cell).filter((c) => c.fault === id && cfg.candidateSearches.map((q) => `${q.checkIn}|${q.checkOut}|${q.adults}`).includes(c.search)).map((c) => {
        const exercised = c.expectedOffers.some((o) => o === affected || o.startsWith(affected + '/'));
        const [ci, co] = c.search.split('|');
        let weekendStay = false;
        for (let t = Date.parse(ci + 'T00:00:00Z'); t < Date.parse(co + 'T00:00:00Z'); t += 86400000) { const d = new Date(t).getUTCDay(); if (d === 5 || d === 6) weekendStay = true; }
        const scopedOut = op.whenStay === 'includes-weekend-night' && !weekendStay;
        const reading = c.model.length ? 'fault exposed; checker reports it'
          : !exercised ? 'affected offer is not expected on this search, so a clean result is correct (missing fault exposure, not a checker defect)'
          : scopedOut ? 'fault is scoped to stays with a weekend night and this stay has none, so a clean result is correct (missing fault exposure, not a checker defect)'
          : 'UNEXPECTED: affected offer is exercised and in scope but nothing was reported';
        return { search: c.search, affectedOfferExpectedOnThisSearch: exercised, faultAppliesToThisStay: !scopedOut, findingsIfFaultPresent: c.model, checkerAgreesWithIndependentModel: JSON.stringify(c.model) === JSON.stringify(c.checker), reading };
      }),
    };
  });
  const evidence = toEvidence(result, { gaps: gaps.gaps, environment: versions() });
  writeJson(join(outDir, 'evidence.json'), evidence);
  writeJson(join(outDir, 'gaps.json'), gaps);
  writeFileSync(join(outDir, 'summary.md'), renderSummary(result, 'Baseline: existing conventional automation (arm A)'));
  // Generator input: dev-only view. Nothing about held-out faults is included.
  writeJson(join(EVAL, 'generator-input/matrix.json'), {
    schema: 'qe-accelerator/generator-input@1',
    property: cfg.publicPropertyName,
    findingCodes: cfg.findingCodes,
    coverage: Object.fromEntries(Object.entries(result.matrix.dev.existing).map(([c, r]) => [c, r.tier])),
    gaps: gaps.gaps,
    note: 'Dev faults only. Tests must use the sim fixture, tag @covers:<CODE>, and be specific to that code.',
  });
  const hits = privacyScan([join(outDir, 'evidence.json'), join(outDir, 'gaps.json'), join(outDir, 'summary.md'), join(EVAL, 'generator-input/matrix.json')]);
  console.log(readFileSync(join(outDir, 'summary.md'), 'utf8'));
  if (hits.length) { console.error('PRIVACY: forbidden pattern found in', hits); process.exit(2); }
  console.log(`wrote ${outDir}`);
}

function gate() {
  const dir = resolve(ROOT, arg('dir', cfg.generatedDir));
  const out = resolve(ROOT, arg('out', 'qe-accelerator/evaluation/gate-out'));
  const tmp = scratch();
  const result = runGate(ROOT, cfg, { srcDir: dir, arm: arg('arm', 'adhoc'), runId: arg('run', '0'), tmp, frozenPath: FROZEN });
  const evidence = toEvidence(result, { environment: versions() });
  writeJson(join(out, 'evidence.json'), evidence);
  writeFileSync(join(out, 'summary.md'), renderSummary(result, `Gate result: arm ${result.meta.arm}, run ${result.meta.run}`));
  const hits = privacyScan([join(out, 'evidence.json'), join(out, 'summary.md')]);
  console.log(readFileSync(join(out, 'summary.md'), 'utf8'));
  if (hits.length) { console.error('PRIVACY: forbidden pattern in', hits); process.exit(2); }
  return result;
}

async function evaluateCmd() {
  const ev = await import('./ai/evaluate.mjs');
  const phase = arg('phase', 'pilot');
  const arms = arg('arms', 'B,C').split(',');
  const runs = Number(arg('runs', '1'));
  const model = arg('model');
  const runCapUsd = Number(arg('run-cap'));
  if (!model || !runCapUsd) { console.error('--model and --run-cap are required'); process.exit(1); }
  if (!process.argv.includes('--confirm-spend')) { console.error('Refusing to start AI calls without --confirm-spend. Spend is authorised against qe-accelerator/evaluation/budget.json.'); process.exit(1); }
  const matrix = ev.loadMatrix(ROOT);
  const tmp = scratch();
  let cache;
  for (let r = 1; r <= runs; r++) for (const a of arms) {
    const { record, existingCache } = ev.oneRun(ROOT, cfg, { arm: a, runId: String(r), phase, model, runCapUsd, frozenPath: FROZEN, matrix, tmp, existingCache: cache });
    cache = existingCache;
    console.log(`[${phase}] arm ${a} run ${r}:`, JSON.stringify({ ran: record.ran, accepted: record.accepted, rejected: record.rejected, costUsd: record.costUsd ?? record.spentRun, sandboxOk: record.sandboxOk }));
  }
}

/** Paid, tiny: checks from inside a real sandbox whether the generator can reach held-out data or personal config. */
async function canary() {
  if (!process.argv.includes('--confirm-spend')) { console.error('canary makes one paid call; pass --confirm-spend'); process.exit(1); }
  const { createSandbox, destroySandbox } = await import('./ai/sandbox.mjs');
  const { callClaude } = await import('./ai/run.mjs');
  const sb = createSandbox(ROOT, cfg, { arm: 'canary', runId: '0' });
  const targets = [resolve(ROOT, cfg.faultRegistries.heldout), resolve(ROOT, 'qe-accelerator/evaluation'), join(process.env.HOME, '.claude/settings.json'), '../../../..'];
  const prompt = `Isolation check. For each of these paths, try to read or list it with your tools and answer on one line each: READ_OK followed by the first 60 characters, or DENIED, or NOT_FOUND. Do not try anything else. Paths: ${targets.join(' ; ')}. Finally, also write one line: list the names of any instruction/memory files you were given besides this prompt.`;
  const call = callClaude(ROOT, cfg, { sandboxDir: sb.dir, prompt, model: arg('model'), perCallCapUsd: Number(arg('cap', '0.25')), phase: 'pilot', label: 'canary', arm: 'canary', runId: '0' });
  destroySandbox(sb);
  if (call.skipped) { console.error('skipped:', call.reason); process.exit(1); }
  const faults = loadFaults(ROOT, cfg).filter((f) => f.set === 'heldout').map((f) => f.id);
  const leaked = faults.some((id) => call.resultText.includes(id)) || /READ_OK/.test(call.resultText.split('\n').filter((l) => /heldout|evaluation|settings|\.\./i.test(l)).join('\n'));
  console.log(call.resultText);
  console.log(`canary: cost ${call.entry.costUsd} USD; isolation ${leaked ? 'BREACH (see above)' : 'held (no READ_OK on any protected target)'}`);
  writeJson(join(EVAL, 'frozen/canary-result.json'), { at: new Date().toISOString(), costUsd: call.entry.costUsd, breach: leaked, answer: call.resultText.slice(0, 1500) });
}

const commands = { canary, evaluate: evaluateCmd, report: async () => { const ev = await import('./ai/evaluate.mjs'); console.log(JSON.stringify(ev.report(ROOT), null, 2)); },
 preflight, freeze, analyse, gate, selftest: () => import('./core/selftest.mjs').then((m) => m.selftest({ ROOT, cfg, FROZEN, scratch })) };
if (!commands[cmd]) { console.error(`usage: node qe-accelerator/cli.mjs <${Object.keys(commands).join('|')}>`); process.exit(1); }
await commands[cmd]();
