# short-context

Makes coding agents work in a short context on purpose — Claude Code and opencode,
installable in one command.

Derived from **You don't need long context** (Belcak et al., arXiv:2611.05306):

- Generating a token gets up to **7× more expensive** at a 256K window than at 16K;
  decode throughput collapses the same way.
- Frontier models lose **little to no accuracy** under frequent compaction at 16K
  total / 12K threshold — SWE-bench and τ²-bench hold, at a fraction of the cost.
- What preserves accuracy is not a summary. It is a **forward brief**: verbatim task,
  current occupation and next step, decomposed plan, completion criteria, artifact
  pointers.
- Long inputs belong in the filesystem, read selectively — never pasted into the window.

## What this installs

Three levers, all of them enforced by the harness rather than by good intentions:

| Lever | Claude Code | opencode |
|---|---|---|
| Rules in every session | `SessionStart` hook | plugin `system.transform` |
| Compaction produces a brief | `PreCompact` hook → custom instructions | `session.compacting` → prompt replaced |
| Compaction triggers early | `autoCompactWindow` capped | `limit.context` capped + `compaction.prune` |
| Oversized output → pointer | transcript-measured advisory at 55/70/85 % | tool output cut to head+tail, full text spilled to `.context/spill/` |

## Install

```bash
./install.sh                  # both agents
./install.sh --claude         # Claude Code only
./install.sh --opencode       # opencode only
./install.sh --window 80000   # tighter window (default 120000)
./install.sh --uninstall      # remove, restore backups
```

Every touched file is backed up to `<file>.bak-short-context` first; a re-run replaces
only the entries owned by this package.

## The behaviour

Rules are in [`lib/rules.md`](lib/rules.md), the compaction brief in
[`lib/brief.md`](lib/brief.md), the portable skill in [`skill/SKILL.md`](skill/SKILL.md).
Agents keep their working state in `.context/BRIEF.md` in the repo.

## Is this better than the fabrik hooks?

The `herdr-factory-loop-skill` fabric already had the right idea — `m2herd-precompact.sh`
fires on `PreCompact`, `m2herd-budget.js` watches a statusline bridge. Two differences:

1. **Scope.** The fabric keys on `.m2herd/` or `herd.conf`, so it is inert in every
   repo that is not a herd workspace; and its budget only speaks at 60/75/85 % of a
   384K window — that is late and wide. This package is global, keys on nothing, and
   assumes a small window.
2. **Measurement.** The fabric reads `/tmp/claude-ctx-<sid>.json`, written by a
   statusline that is not configured on this box — so the budget hooks currently exit
   silently. This package measures from the transcript instead and needs no statusline.

Reused from the fabric on purpose: the hook I/O contract (stdin JSON, silent-fail,
never block a tool), the `PreCompact` seam, and the "the folder holds the context, the
agent holds pointers" model. If you run herds, keep both — they do not collide, the
hook matchers differ.

## The brief is written by a subagent, not by the expensive model

Claude Code gets a `brief-writer` agent (`~/.claude/agents/brief-writer.md`) pinned to
`model: sonnet` with `acceptEdits`, restricted to Read/Grep/Bash/Write. At the 55 % mark
the pressure hook hands the main agent the exact dispatch:

```
Task(subagent_type: "brief-writer", prompt: "<task> | transcript: <path>")
```

The subagent reads the transcript on its own budget, writes `.context/BRIEF.md`, returns
one path. The main model spends ~20 tokens instead of reading back its own history, and
the brief is written by a model that costs a fraction of the orchestrator. The main agent
then compacts and continues from the file.

## Tradeoff

Short context truncates whatever is not written down. One long read with no
intermediate artifacts is cheaper with a wide window than with a compaction cycle.
Start at 120K; tighten to 60K when the work is exploratory, widen for large single
dumps.# Install without a checkout:

```bash
curl -sSL https://raw.githubusercontent.com/machine-machine/short-context/main/bootstrap.sh | bash -s -- --claude
```

