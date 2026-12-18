# Relay · AI usage and revision log

**Klymb Vibe Code, 19 December 2026 IST.** This is a redacted working summary. It separates participant direction from the design and testing work Codex performed. Private messages, account details and authorization records are omitted.

## Participant direction

The opening request asked Codex to inspect the competition email, retrieve the winning conditions and correct an earlier mistake. When asked which mistake mattered, the participant selected **“Weak project or insufficient testing”**. The participant authorized a public demo for review and reserved final submission for themselves.

## How the build was steered

Codex read the current official Vibe Code problem statements and score breakdown. With 70 points depending on case performance, it picked The Crisis Manager for its checkable constraints. These are paraphrased working goals from the session, not a transcript of additional participant messages.

| Working goal | Implementation | How it was challenged or revised |
|---|---|---|
| Prove the workshop fits before keeping it. | Use actual room capacity, event charges, staff shifts and per-block room cost. | Reduced the backup hall from 220 to exactly 200 and then 199 seats. Changed the cost by one rupee. The boundary tests require the decision to flip. |
| Find a schedule that avoids a greedy room choice. | Model room and time placement jointly with binary variables. | A smaller workshop can use either room, while a larger one only fits the first. The optimizer moves the smaller one and retains both. Added a seeded exhaustive comparison and a first-fit baseline. |
| Protect completed events and explain impossible budgets. | Charge started sessions exactly once and lock their crew, time and room. | Cut funding below committed costs. The output shows the deficit and suspends future work. Introduced deliberate record corruption to exercise an independent checker. |
| Show what keeping a headliner would displace. | Add a reversible single-event priority override. | In the full demo, protecting the band displaces the closing concert. A separate small test forces a trade from two events to one. |
| Verify the browser artifact independently. | Use a worker and embed the solver so the demo runs offline. | The first browser run failed because a worker tried to fetch a relative WebAssembly URL. Switched to direct compilation of the embedded bytes. Added a test that executes the shipped worker and compares it with Node on both fixtures. |
| Make a new judge case replayable. | Accept editable JSON and export the input with all snapshots. | Preserved event IDs through normalization after finding that a second pass could lose them. Tested export replay, invalid JSON and recovery with a valid case. |
| Make the decision readable on a phone. | Use a two-column incident history on narrow screens. | The first 390-pixel check clipped the current step. The revised screen showed all four steps. |
| Explain why the planner stops at 27. | Compute a separate optimistic lower bound that ignores conflicts and staffing. | Fixed the expected 28-event floor at ₹3,68,850 in a regression test. It exceeds the revised budget by ₹18,850. |

## Reproduce

Run `npm ci --ignore-scripts`, `npm run build` and `npm test`. The small-case comparator uses 250 deterministic seeds. The full-size stress run uses 40 generated scenarios with six plans each. The browser review covered protection and undo, a room closure, crew availability, a malformed case, a valid replacement and the cost calculation. All results are on fictional examples. No official test-set result or prize prediction is claimed.

Codex generated and revised the application, test scripts and documentation. HiGHS and its JavaScript bindings supply the existing optimization engine. Node.js, npm, Git, GitHub Pages and Prettier were development or hosting tools. No prior festival application, private event data or runtime AI service was used.

## Public demo review

A live check at ₹3,75,000 brought the band back, kept 28 sessions and preserved 14 completed ones. It exposed a singular/plural error and an update summary that showed moves and cancellations while omitting restorations. Version 1.0.1 reports the restoration, labels the cost change and adds that exact replan to the automated suite.
