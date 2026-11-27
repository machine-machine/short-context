# Context discipline — keep the window short on purpose

Derived from *You don't need long context* (Belcak et al., arXiv:2611.05306).
Findings encoded here:

- Frequent compaction at a **low, fixed threshold** costs little to no accuracy on
  frontier models (16K total / 12K threshold held SWE-bench and τ²-bench), while
  long contexts cost up to 7× per generated token and collapse decode throughput.
- The compactions that preserve accuracy are **not summaries**. They are
  forward-looking briefs: verbatim task, current occupation + next step,
  decomposed plan, completion criteria, artifact pointers.
- Long inputs should enter as **files read selectively**, never as pasted walls.
- The strongest regime (single-action compaction) takes **one action per context**.

## Rules

1. **One action per turn.** One tool call, then read the result and decide. Batch
   only genuinely independent reads.
2. **Never paste a whole file or whole output.** Locate first (`rg -n`, `sed -n 'a,bp'`,
   `head -n 40`), then read exactly the window needed. Pointers over pastes.
3. **Externalize state.** Plan, decisions, exact paths and verification results live in
   `.context/BRIEF.md`. The window holds the pointer; the disk holds the facts.
4. **Compact early, offload the brief.** At ~55% of the window dispatch the
   `brief-writer` subagent (Task, runs on sonnet, costs none of your window):
   `Task(subagent_type: "brief-writer", prompt: "<task> | transcript: <path>")`.
   It writes `.context/BRIEF.md` from the transcript. Then `/compact`.
   Do not wait for the automatic compaction at the edge of the window, and do not
   write the brief yourself if the subagent is available.
5. **Brief, not narrative.** The brief contains only what the *next* stretch needs —
   no chat history, no restated code, no reasoning already applied. Dead ends are
   listed so they are not re-walked.
6. **Reload after compaction.** Read `BRIEF.md`, continue. Never re-derive what the
   brief already states.
7. **Write facts down as they appear.** Anything you would need to look up again goes
   into `BRIEF.md` immediately, not into the window.