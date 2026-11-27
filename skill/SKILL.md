---
name: short-context
version: 1.0.0
description: 'Keep the context window short on purpose — one action per turn, selective reading instead of pasting, state externalized to .context/BRIEF.md, compaction early and as a forward brief. Triggers: context budget, compaction, "running out of context", /compact, long file dumps, token cost, or whenever a task will run long.'
---

# short-context

Behaviour derived from *You don't need long context* (Belcak et al., arXiv:2611.05306):
frequent compaction at a low fixed threshold costs little to no accuracy, and the
compactions that hold accuracy are forward briefs, not summaries.

## When to apply

Always. The rules cost one line each and pay for themselves once a task exceeds a
handful of tool calls.

## When to Use

- A task will exceed a handful of tool calls, or the window is already past half.
- Before dumping a large file or a long command output into the conversation.
- The user says /compact, "running out of context", or asks about token cost.

## Rules

1. **One action per turn.** One tool call, then read the result and decide. Batch
   only genuinely independent reads.
2. **Never paste a whole file or whole output.** Locate first (`rg -n`, `sed -n 'a,bp'`,
   `head -n 40`), then read exactly the window you need.
3. **Externalize state.** Objective, plan, decisions, exact paths and verification
   results live in `.context/BRIEF.md`. The window holds pointers, the disk holds facts.
4. **Compact early, offload the brief.** Around 55% of the window dispatch the
   `brief-writer` subagent — Claude Code: `Task(subagent_type: "brief-writer", prompt: "<task> | transcript: <path>")`,
   pinned to sonnet — then compact. Do not write the brief yourself on the expensive model.
   Do not wait for automatic compaction at the edge.
5. **Brief, not narrative.** No chat history, no restated code, no reasoning already
   applied. Dead ends are listed so they are not re-walked.
6. **Reload after compaction.** Read `.context/BRIEF.md` and continue.

## `.context/BRIEF.md` shape

```markdown
# Brief

## Objective
<verbatim task>

## Now
<current action> → next: <exact command or edit>

## Plan
1. <remaining subgoal, in order>

## Done when
<concrete completion condition>

## Facts
- verified: <path>:<line>, <command output>
- unverified: <assumption>

## Dead ends
- <approach that failed>
```

## Harness notes

- **Claude Code**: hooks installed by `short-context/install.sh` inject these rules at
  session start, replace the compaction prompt with the brief spec, and advise at
  55/70/85% of `modelSettings.autoCompactWindow`.
- **opencode**: the `short-context` plugin injects the rules into the system prompt,
  sets the compaction prompt, shrinks oversized tool output to head+tail with the full
  text spilled to `.context/spill/`, and caps `limit.context` in the config.
- **Other agents** (Hermes, codex, cursor): put this file in the repo's `AGENTS.md`
  or the agent's rules directory; nothing else is required.

## Tradeoff, stated plainly

A short window buys cost and latency (3.6–7× per token at 16K vs 256K) and forces
better housekeeping, but it truncates what is recoverable without a command: raw
logs, one-off values, anything not written to the brief. If a task is one long read
with no intermediate artifacts, a wider window is cheaper than a compaction cycle.