#!/usr/bin/env node
// sc-pressure.js — Claude Code PostToolUse hook: keep the window short on purpose.
//
// Measures the live context from the session transcript (the usage block of the
// newest assistant message: input + cache reads + cache writes + output), compares
// it against a deliberately small window, and steers the agent to brief + compact
// long before the automatic compaction at the edge of the real window.
//
// Contract: stdin JSON, 10s stdin guard, silent-fail, never blocks a tool.
// Thresholds 55 / 70 / 85 % of SHORT_CONTEXT_WINDOW (default 120000); a 4-tool-use
// debounce applies below 70 %, escalation bypasses it.

const fs = require('fs');
const os = require('os');
const path = require('path');

const WARN = 55, HIGH = 70, CRIT = 85;
const RANK = { warn: 1, high: 2, crit: 3 };
const DEBOUNCE = 4;
const TAIL_BYTES = 262144;
const WINDOW = Number(process.env.SHORT_CONTEXT_WINDOW) > 0
  ? Number(process.env.SHORT_CONTEXT_WINDOW) : 120000;

const die = () => process.exit(0);
const timer = setTimeout(die, 10000);

function lastUsageTokens(file) {
  let fd;
  try {
    const { size } = fs.statSync(file);
    const start = Math.max(0, size - TAIL_BYTES);
    const buf = Buffer.alloc(size - start);
    fd = fs.openSync(file, 'r');
    fs.readSync(fd, buf, 0, buf.length, start);
    const lines = buf.toString('utf8').split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (!line || line[0] !== '{') continue;
      let rec;
      try { rec = JSON.parse(line); } catch (e) { continue; }
      const u = rec && rec.message && rec.message.usage;
      if (!u) continue;
      const n = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0)
        + (u.cache_creation_input_tokens || 0) + (u.output_tokens || 0);
      if (n > 0) return n;
    }
  } catch (e) {
    return null;
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch (e) {} }
  }
  return null;
}

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('error', die);
process.stdin.on('data', (c) => { input += c; });
process.stdin.on('end', () => {
  clearTimeout(timer);
  try {
    const data = JSON.parse(input);
    const sid = data.session_id;
    const transcript = data.transcript_path;
    if (!sid || !transcript || /[/\\]|\.\./.test(sid)) die();

    const used = lastUsageTokens(transcript);
    if (!used) die();

    const pct = Math.round((used / WINDOW) * 100);
    const floor = { warn: WARN, high: HIGH, crit: CRIT };
    let level = null;
    if (pct >= CRIT) level = 'crit';
    else if (pct >= HIGH) level = 'high';
    else if (pct >= WARN) level = 'warn';
    if (!level) die();

    const statePath = path.join(os.tmpdir(), `sc-pressure-${sid}.json`);
    let state = { calls: 0, level: null, briefed: false };
    try { state = Object.assign(state, JSON.parse(fs.readFileSync(statePath, 'utf8'))); } catch (e) {}
    state.calls += 1;

    const escalated = state.level ? RANK[level] > RANK[state.level] : true;
    if (!escalated && state.calls < DEBOUNCE && state.level === level) {
      fs.writeFileSync(statePath, JSON.stringify(state)); die();
    }
    state.calls = 0;
    state.level = level;

    // At the first cross of 70 % drop a brief skeleton the agent only has to fill.
    const cwd = data.cwd || process.cwd();
    const brief = path.join(cwd, '.context', 'BRIEF.md');
    if (!state.briefed && pct >= HIGH) {
      try {
        if (!fs.existsSync(brief)) {
          fs.mkdirSync(path.dirname(brief), { recursive: true });
          fs.writeFileSync(brief,
            '# Brief\n\n## Objective\n\n## Now\n\n## Plan\n\n## Done when\n\n## Facts (verified | unverified)\n\n## Dead ends\n');
        }
      } catch (e) {}
      state.briefed = true;
    }
    fs.writeFileSync(statePath, JSON.stringify(state));

    const left = WINDOW - used;
    const via = `Task(subagent_type: "brief-writer", prompt: "<task> | transcript: ${transcript}")`;
    let msg;
    if (level === 'warn') {
      msg = `context ${used} of ${WINDOW} tokens (${pct}%). Dispatch the brief-writer subagent now — ${via} — then /compact before the window fills.`;
    } else if (level === 'high') {
      msg = `context ${used} of ${WINDOW} tokens (${pct}%, ~${left} left). Stop opening new ground. Finish the current action, dispatch the brief-writer subagent — ${via} — then /compact.`;
    } else {
      msg = `context ${used} of ${WINDOW} tokens (${pct}%). Compact now: dispatch the brief-writer subagent — ${via} — and /compact before the next large read. Anything not in .context/BRIEF.md is lost.`;
    }

    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PostToolUse',
        additionalContext: `[short-context] ${msg}`,
      },
    }));
  } catch (e) { /* silent */ }
  process.exit(0);
});