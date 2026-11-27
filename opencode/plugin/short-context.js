// short-context — opencode plugin
//
// Port of the Claude Code hooks. Three levers, all of them matching
// "You don't need long context" (arXiv:2611.05306):
//   1. rules in the system prompt: one action per turn, selective reading,
//      state on disk, compact early, brief not narrative;
//   2. the compaction prompt replaced by a forward brief spec;
//   3. oversized tool output cut to head+tail with the full text spilled to
//      .context/spill/ — pointers over pastes — plus a budget advisory once
//      the live token count passes 55 / 70 / 85 % of the configured window.
//
// Silent on every error: a broken hook must never break the session.

import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const WINDOW_DEFAULT = 120000;
const WARN = 0.55, HIGH = 0.7, CRIT = 0.85;
const DEBOUNCE = 4;
const KEEP_HEAD = 60, KEEP_TAIL = 20, MAX_CHARS = 12000;

const RULES = `## Context discipline — short context by default

Later tokens cost more. Keep this window small on purpose.

1. One action per turn: one tool call, read the result, then decide.
2. Never paste a whole file or whole output. Locate first (rg -n, sed -n 'a,bp', head -n 40), then read only that window.
3. Externalize state: plan, decisions, exact paths and verification results go into .context/BRIEF.md. The window holds pointers, the disk holds facts.
4. Compact early: at ~55% of the window refresh .context/BRIEF.md and compact. Do not wait for automatic compaction.
5. The brief is forward-looking, never a narrative: objective, current step + next command, remaining plan, completion criteria, verified vs unverified facts, dead ends.
6. After compaction read .context/BRIEF.md and continue; never re-derive what it states.`;

const BRIEF = `Stop work. Write only a concise handoff brief; do not call tools.
The conversation is replaced by the system prompt, the task and this brief.

1. Objective — one line, verbatim from the task.
2. Now — what you are doing this moment and the exact next command or edit.
3. Plan — remaining subgoals in execution order.
4. Done when — the concrete completion condition.
5. Facts — exact paths, symbols, values, outputs, marked verified or unverified.
6. Dead ends — approaches that failed and must not be repeated.

Drop chat history, restated code, already-applied reasoning, and anything recoverable with one narrow command.`;

function window_() {
  const n = Number(process.env.SHORT_CONTEXT_WINDOW);
  return Number.isFinite(n) && n > 0 ? n : WINDOW_DEFAULT;
}

function spill(dir, tool, text) {
  try {
    const d = path.join(dir, ".context", "spill");
    fs.mkdirSync(d, { recursive: true });
    const f = path.join(d, `${Date.now()}-${tool.replace(/[^\w.-]/g, "_")}.txt`);
    fs.writeFileSync(f, text);
    return f;
  } catch {
    return null;
  }
}

export const ShortContext = async ({ directory, worktree }) => {
  const root = worktree || directory || process.cwd();
  const statePath = path.join(os.tmpdir(), `sc-pressure-oc-${process.pid}.json`);
  const state = { used: 0, calls: 0, level: null, briefed: false };
  const load = () => {
    try { Object.assign(state, JSON.parse(fs.readFileSync(statePath, "utf8"))); } catch {}
  };
  const save = () => { try { fs.writeFileSync(statePath, JSON.stringify(state)); } catch {} };

  return {
    "experimental.chat.system.transform": async (_input, output) => {
      output.system.push(RULES);
    },

    "experimental.session.compacting": async (_input, output) => {
      output.prompt = BRIEF;
      output.context.push(
        "The repo may keep a working brief at .context/BRIEF.md; fold it in and keep its paths. Rewrite that file after compacting.",
      );
    },

    event: async ({ event }) => {
      try {
        if (event?.type !== "message.updated") return;
        const tokens = event.properties?.info?.tokens;
        if (!tokens) return;
        const used = (tokens.input || 0) + (tokens.output || 0)
          + (tokens.cache?.read || 0) + (tokens.cache?.write || 0);
        if (used > 0) { load(); state.used = used; save(); }
      } catch {}
    },

    "tool.execute.after": async (input, output) => {
      try {
        const text = output.output || "";
        if (text.length > MAX_CHARS) {
          const lines = text.split("\n");
          if (lines.length > KEEP_HEAD + KEEP_TAIL) {
            const file = spill(root, input.tool, text);
            const omitted = lines.length - KEEP_HEAD - KEEP_TAIL;
            output.output = [
              ...lines.slice(0, KEEP_HEAD),
              `… ${omitted} lines omitted${file ? ` — full output at ${file}` : ""} (read the window you need, not the file)`,
              ...lines.slice(-KEEP_TAIL),
            ].join("\n");
          }
        }

        // Budget advisory, appended to the tool result so it lands in-context.
        load();
        state.calls += 1;
        const pct = state.used / window_();
        let level = null;
        if (pct >= CRIT) level = "crit";
        else if (pct >= HIGH) level = "high";
        else if (pct >= WARN) level = "warn";
        if (!level) { save(); return; }

        const rank = { warn: 1, high: 2, crit: 3 };
        const escalated = state.level ? rank[level] > rank[state.level] : true;
        if (!escalated && (state.level !== level || state.calls < DEBOUNCE)) { save(); return; }
        state.calls = 0;
        state.level = level;

        const brief = path.join(root, ".context", "BRIEF.md");
        if (!state.briefed && level !== "warn") {
          try {
            if (!fs.existsSync(brief)) {
              fs.mkdirSync(path.dirname(brief), { recursive: true });
              fs.writeFileSync(brief, "# Brief\n\n## Objective\n\n## Now\n\n## Plan\n\n## Done when\n\n## Facts (verified | unverified)\n\n## Dead ends\n");
            }
          } catch {}
          state.briefed = true;
        }
        save();

        const msg = level === "warn"
          ? "refresh .context/BRIEF.md now, then compact before the window fills"
          : level === "high"
            ? `stop opening new ground, finish the current action, update ${brief}, then compact`
            : "compact now — write the brief and compact before the next large read";
        output.output += `\n\n[short-context] ${state.used} of ${window_()} tokens (${Math.round(pct * 100)}%): ${msg}.`;
      } catch {}
    },
  };
};

export default ShortContext;