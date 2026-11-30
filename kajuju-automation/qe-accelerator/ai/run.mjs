import { spawnSync } from 'node:child_process';
import { authorise, record } from './budget.mjs';

/**
 * One headless Claude Code call. Tools are restricted at the source: only Read, Write, Glob and Grep exist,
 * Write is allowed only inside the generated directory, there is no Bash (so no shell reads of anything),
 * no MCP, no web, no slash commands or skills, and no session persistence. Spend is authorised against the
 * ledger before the call and recorded after it.
 */
export function callClaude(root, cfg, { sandboxDir, prompt, systemAppend, model, perCallCapUsd, phase, label, arm, runId, jsonSchema }) {
  const gate = authorise(root, { phase, perCallCapUsd });
  if (!gate.ok) return { skipped: true, reason: gate.reason };
  const bin = process.env.QE_CLAUDE_BIN ?? 'claude';
  const args = [
    '-p', prompt,
    '--model', model,
    '--output-format', 'json',
    '--max-budget-usd', String(perCallCapUsd),
    '--no-session-persistence',
    '--setting-sources', 'project',
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--tools', 'Read,Write,Glob,Grep',
    '--allowedTools', 'Read', 'Glob', 'Grep', `Write(${cfg.generatedDir}/**)`,
    '--permission-mode', 'default',
  ];
  if (systemAppend) args.push('--append-system-prompt', systemAppend);
  if (jsonSchema) args.push('--json-schema', JSON.stringify(jsonSchema));
  const t0 = Date.now();
  const r = spawnSync(bin, args, { cwd: sandboxDir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' } });
  const wallMs = Date.now() - t0;
  let out = null;
  try { out = JSON.parse(r.stdout); } catch { /* handled below */ }
  const usage = out?.usage ?? {};
  const entry = {
    phase, label, arm, runId, model,
    perCallCapUsd,
    costUsd: out?.total_cost_usd ?? null,
    tokens: { input: usage.input_tokens ?? null, output: usage.output_tokens ?? null, cacheRead: usage.cache_read_input_tokens ?? null, cacheCreate: usage.cache_creation_input_tokens ?? null },
    durationMs: out?.duration_ms ?? wallMs,
    wallMs,
    numTurns: out?.num_turns ?? null,
    isError: out?.is_error ?? (r.status !== 0),
    exitStatus: r.status,
  };
  // If the cost could not be read, charge the full reservation so the ledger can never under-count.
  if (entry.costUsd === null) { entry.costUsd = perCallCapUsd; entry.costEstimated = true; }
  record(root, entry);
  return { skipped: false, entry, structured: out?.structured_output ?? null, resultText: typeof out?.result === 'string' ? out.result : '' };
}
