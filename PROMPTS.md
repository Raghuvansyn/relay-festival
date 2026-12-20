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

## Pre-submission review · v1.0.2

The participant asked for a fresh evaluation of the tests and the reason for selecting this problem. The initial 25 tests passed in a clean clone. I then exercised a solver deadline of 0.00001 seconds on the main example. All four steps had returned empty schedules despite having feasible assignments. This exposed a gap that ordinary feasibility checks alone cannot detect.

- Codex added a fallback that checks five ordering strategies against any valid solver assignment. It rejects fractional results. The forced timeout now keeps 27 events with priority 87. The normal result keeps 27 with priority 88. The UI identifies a time limit instead of claiming optimality.
- Codex ran another exhaustive comparison with individual crews, overlapping blocks, competing speakers and evolving restrictions. The planner matched all 500 local stage optima for count and priority. This comparison holds past decisions fixed and makes no claims about decisions made with advance knowledge of future disruptions.
- A reduced budget followed by a speaker withdrawal and funding recovery showed that an unchanged cancellation could display an old explanation. The current reason now follows the latest constraints. The older change log remains intact.
- Adding an incident now rechecks the displayed history and solves only the new step. The checker also rejects incorrect change types, impact figures and spending deltas. Advancing the main example to the end of the day records 27 completed events at the same total spend.

## Review and retest · v1.1.0

The participant challenged whether the live product could handle unfamiliar cases. They requested an independent analysis before implementation, then chose five findings for revision. Codex tested the following fictional cases against the previous version and kept them as editable examples. The earlier 34 passing tests had missed all three issues.

| Observation | Decision and verification |
|---|---|
| In Sapphire, 26 of 30 events finished after the speaker withdrawal, two hall closures and the funding cut. Changing the preferred rooms gave a feasible 29-event alternative under the original constraints. | Measure charges against the funds per pending event. Preserve event count and priority ahead of cost. The new opening locked ₹36,000 less across the first two blocks. All 29 eligible events finished for ₹3,45,000. The test also solves the opening without any future updates. |
| A feasible 30-event day with two-block sessions generated 19,800 variables and the old version stopped. Restricting the start times showed all 30 could fit. | Group identical remaining shifts, solve for counts, then assign and independently check real volunteer IDs. Flexible day now uses 3,300 room choices and 330 crew counts. All 30 events fit for ₹3,00,000. An 80-event regression also exercises the labeled backup path. |
| In Guest series, the speaker control removed the second talk and left the third on the schedule. A speaker ID passed through JSON correctly withdrew both. | Separate the speaker and single-event actions. Verify both paths, including undo, an already finished talk and a speaker ID that matches another event ID. |
| Trying a new timetable required manual JSON edits. The reasoning for the final cancellations appeared far below the opening screen. | Add five editable cases, an input guide and a decision summary above the timetable. The budget view separates locked costs, upcoming charges and shortfall. Check the seat boundary at 199 and 200 and compare the 27-event plan with the minimum for 28. |

The revised suite has 42 tests. The browser worker replays all five examples. These figures refer to synthetic tests only. No official qualifying or fresh cases were available.

## Judge walkthrough and corrections · v1.1.1 · 20 December 2026 IST

The participant noticed that the two help links opened the same information. They asked Codex to review the deployed product from a judge’s perspective before making changes. They then requested fixes for every finding and thorough checks that existing behavior and efficiency were preserved.

| What the walkthrough exposed | What changed and how it was checked |
|---|---|
| Picking a later incident time replaced a typed budget or selected rooms. The form could offer staff with no shifts left. | Preserve valid choices, flag unavailable ones and disable empty actions. Retest ₹3,75,000, zero, a blank field, two selected rooms, a running event and the final block. |
| A forced two-block film displaced two short sessions. The cancellation text claimed it preserved count and priority. | Show the requested override, the actual conflicts and the before/after numbers. The test requires retained events to go from 3 to 2 and priority from 12 to 3. Keep the one-step rule explicit and warn before the next replan. |
| Closing Amphitheatre after the sponsor withdrawal gave incomplete summaries. | Derive counts from the same log. Verify two moves, one restoration, two cancellations and ₹3,49,600 in planned spend. |
| Switching steps or demos lost comparison context. Imported results opened at the end. | Preserve filters and the last custom case in memory. Recompute from the saved input and restore the selected step. Export a fictional plan from an earlier step and reopen it through the browser file picker. |
| Repeated controls, repeated cells and narrow layouts made the plan harder to inspect. | Separate usage help, model assumptions, verification and cost calculation. Show a single spanning card per event, fit statuses into phone rows and add direct access to the change log. Check 30 two-block events and the selected step on a long timeline. |

Twenty additional regression tests bring the suite to 62. The original speaker test uses the shared simulated browser controls and retains its behavioral assertions. A separate local comparison ran 100 fictional inputs through the v1.1.0 and v1.1.1 bundled workers, covering 708 stages. Schedules, assignments, spending, priorities, statuses and audit results matched. Only the explanation text differed. This check used the five examples and generated variants, with no access to the organizer’s cases. The optimizer, dependency versions and scoring objective are unchanged.
