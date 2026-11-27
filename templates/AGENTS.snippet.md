# short-context — repo opt-in

Paste into the repo's `AGENTS.md` / `CLAUDE.md` when a project should carry the
discipline with it, for agents that have no global install.

```markdown
## Context discipline — short context by default

Later tokens cost more. Keep the window small on purpose.

1. One action per turn: one tool call, read the result, then decide.
2. Never paste a whole file or whole output. Locate first (`rg -n`, `sed -n 'a,bp'`,
   `head -n 40`), then read only that window.
3. Externalize state: objective, plan, decisions, exact paths and verification results
   go into `.context/BRIEF.md`. The window holds pointers, the disk holds facts.
4. Compact early: at ~55% of the window refresh `.context/BRIEF.md`, then compact.
5. The brief is forward-looking, never a narrative: objective, current step + next
   command, remaining plan, completion criteria, verified vs unverified facts, dead ends.
6. After compaction read `.context/BRIEF.md` and continue; never re-derive what it states.
```

Add `.context/spill/` to `.gitignore`; keep `.context/BRIEF.md` if the brief should
travel with the branch.