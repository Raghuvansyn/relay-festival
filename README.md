# Relay · Festival control

[Open the live planner](https://raghuvansyn.github.io/relay-festival/) · [AI build log](PROMPTS.md) · [Festival input](examples/festival.json) · [Workshop input](examples/workshop.json)

**Klymb Vibe Code Hackathon 2026 · Problem 3, The Crisis Manager**
The question Relay answers is how much of a festival can still go ahead after rooms, speakers and funding disappear. It returns a schedule with named volunteer IDs, a reconciled budget and a separate change log after every disruption.

**Deployed revision** — [v1.1.1](https://github.com/Raghuvansyn/relay-festival/tree/v1.1.1). GitHub Pages serves the checked-in `docs/` directory from that revision. The UI and solver run in the browser, including offline after saving the HTML file. No sign-in, analytics, API keys or paid services.

## Run a fresh case

On the [live site](https://raghuvansyn.github.io/relay-festival/), choose **Open case → Quick test**. Select a starting case, change the numbers and choose **Run case**. You can edit multiple events and venues before solving. For your own timetable, choose **JSON or file** and paste a [scenario](#input-contract) or load a JSON file. **Save input** keeps the test. **Export plan** includes all results, the selected step and the input.

| Starting case | What to test | Expected result on the supplied inputs |
|---|---|---|
| [Workshop rescue](examples/workshop.json) | Change Backup hall from 199 to 200 seats for 200 guests. | The first plan after closure drops the workshop. The second keeps it for ₹3,20,000. |
| [Sapphire](examples/sapphire.json) | Compare initial room charges with preferred venues, then replay the sponsor cut. | The first two blocks lock ₹1,44,000, saving ₹36,000. All 29 eligible sessions finish for ₹3,45,000. |
| [Guest series](examples/guest.json) | Use **Add incident → Speaker cancelled** for Maya after the first talk. Undo and try **Cancel one event** instead. | Withdrawing the guest removes both future sessions. Cancelling one event leaves the third talk scheduled. |
| [Flexible day](examples/flexible.json) | Inspect the schedule for 30 two-block events across 12 blocks. | All 30 fit for ₹3,00,000. Volunteer IDs stay the same for both blocks of each event. |
| [Pulse Fest](examples/festival.json) | Compare a 30% cut with a 25% cut using the Quick test form. | The last stage retains 27 and 28 events respectively. |

## Try it in one minute

1. Start with **Pulse Fest**. Click **Initial plan**, then **Two rooms closed**. Five events move. Scroll to North Hall and open **Music workshop** to check its 200 attendees, 220 seats and crew.
2. Click **Sponsor withdraws**. The budget drops to ₹3,50,000. Fourteen completed events stay locked. **See the calculation** shows why keeping 28 would cost at least ₹3,68,850.
3. Open the cancelled **Band battle** in the change log. Choose **Try protecting this event**. The band returns, the closing concert drops out, and total spend changes to ₹3,49,350. Protection lasts for this replan only. A later update can change unstarted sessions. Click **Undo** to restore the original.
4. Choose **Workshop rescue** to test the organizer’s example. The open 120-seat lab cannot hold 200 people. The 220-seat hall works. Close that hall with **Add incident** to see the cancellation.
5. Use **Crew** for unassigned IDs and **Export plan** for a complete replayable record. All inputs in this repository are fictional.

## Reviewing changes

- **How it works** explains the controls. **Model & assumptions** in the footer describes the objective, limits and evidence. The **Checks passed** badge opens the assignment and budget audit. **See the calculation** opens the separate cost comparison when funds rule out an extra session.
- **This update** counts moves, restorations, cancellations and crew changes at the selected step. The blue timetable color compares each assignment with its original request. Each multi-block session has one card spanning its occupied blocks.
- To check a mixed update, start at **Pulse Fest → Sponsor withdraws**. Close only **Amphitheatre** after 12:00. Two events move, one returns and two drop out. The plan keeps 26 events for ₹3,49,600. On smaller screens use **Changes** to jump to the log and **Back to plan** to return.
- Searching **Events** keeps your filters as you move between steps and tabs. Changing the time in **Add incident** preserves valid selections. Unavailable options are flagged, and elapsed sessions cannot be protected.
- Switching to a demo keeps the most recent custom timeline under **Last custom case** for the current tab. Export before refreshing or closing. Loading an exported plan recomputes the timeline from its input, then opens the saved step if it exists. An input alone opens at its final step.

## What happened in the demo

| Step | Retained | Completed | Planned spend | Budget left |
|---|---:|---:|---:|---:|
| Initial plan | 30 | 0 | ₹4,10,650 | ₹89,350 |
| Keynote withdrawn | 29 | 5 | ₹3,91,050 | ₹1,08,950 |
| Two rooms closed | 29 | 9 | ₹3,94,450 | ₹1,05,550 |
| Sponsor withdraws | 27 | 14 | ₹3,49,750 | ₹250 |

**Why 27?** The 14 committed sessions cost ₹1,66,700. The 14 cheapest remaining sessions need at least ₹2,02,150 more, even if they could share rooms and ignore shift limits. That relaxed lower bound rules out 28. The feasible 27-event assignment proves the maximum for this case. To see the final tally, use **Add incident → Advance time**, choose **After 16:30**, and replan. The same 27 events are now complete, with ₹250 left.

## Run locally

Use Node 22 or 24 and npm. The browser-only version can also be opened directly from `docs/index.html`.

```sh
npm ci --ignore-scripts
npm run build
npm test
npm start
```

Open [localhost](http://127.0.0.1:3814). For a machine-readable replay, use either command below.

```sh
node scripts/demo.js examples/festival.json > plan.json
curl -sS -H 'Content-Type: application/json' --data-binary @examples/workshop.json http://127.0.0.1:3814/api/crisis-manager
```

The optional Node server provides `POST /api/crisis-manager` and `GET /health`. GitHub Pages hosts the browser planner only. Judges can use **Open case → JSON or file** to run fresh cases directly on the live site. The [public brief](https://www.klymb.ai/hackathons/klymb-vibe-code#problems) specified the output for this problem without prescribing an input format. The JSON contract below is Relay’s own.

## Input contract

Use integer INR, non-overlapping time blocks in chronological order and unique IDs within each collection. Use fictional records only. See the small [editable example](examples/workshop.json).

| Field | Meaning |
|---|---|
| `name`, `caseId` | Optional display name and pass-through case reference. |
| `attendees`, `budget` | Maximum concurrent attendance, default 5,000, and the total spending ceiling including committed charges. |
| `slots` | Ordered distinct IDs. Each ID represents one whole time block. |
| `venues[]` | Each has `id`, `capacity`, optional `name`, per-block `cost` and available `slots`. |
| `volunteers[]` | Each has `id`, optional `name` and available `slots`. Omitted availability means all blocks. An empty array means no availability. |
| `events[]` | Each needs `id`, preferred `slot`, `attendance` and minimum `staff`. Optional `name`, preferred `venue`, fixed `cost`, integer `priority` from 1 to 100, `duration` in blocks, `speaker`, exclusive `group`, `allowedSlots` and `allowedVenues`. Higher priority wins ties. |
| `updates[]` | Ordered incidents with `type`, optional `afterSlot` and optional `label`. |

An event may start in any allowed block and must fit entirely in consecutive blocks. Omitted allowed lists permit all. Set `allowedSlots` to a single item to fix the start. Use the same speaker or group ID for sessions that cannot overlap. Omitted costs are zero and priority and duration default to one.

### Incidents

- Use `{"type":"speaker_cancel","speaker":"Maya"}` to withdraw all of Maya’s future talks. Use `{"type":"cancel_event","event":"T2"}` to remove just T2. Older inputs with `speaker_cancel` and an event ID still withdraw that session only.
- `close_venues` takes a `venues` array. `close_venue` also accepts one `venue`. Optional `slots` restricts closure to named future blocks.
- `volunteer_absent` accepts `volunteer` or `volunteers` and optional future `slots`.
- `budget_cut` takes `percent` or `amount`. `set_budget` takes the new total `budget`. Percentage cuts round the remaining total down to whole INR.
- `advance` with `afterSlot` locks elapsed work. Other updates can advance time in the same way. Omitting the field keeps the current time. Time never goes backwards.
- `protect_event` with an `event` gives one unstarted event first priority for that replan only. It cannot override feasibility. The result reports whether the request succeeded.

### Output contract

`snapshots[0]` is the initial plan. Every later element reflects exactly one more update. Each includes the following.

- `schedule[]` has every event ID, status, start and occupied slots, venue ID, staffing IDs, attendance, cost and lock flag. Cancelled rows include a current reason, empty assignments and zero cost.
- `retained` counts completed, in-progress and scheduled events. `completed` counts only sessions that ended. `committed` includes all started sessions.
- `totalSpend`, `budget` and `remainingFunds` reconcile. `shifts[]` includes the unassigned IDs on duty in each block.
- `changes[]` records before and after locations, cost differences and reasons. `impact` summarizes net changes. Initial placement changes compare against preferences, with no prior charges.
- `solverStatus`, `audit` and `nextEvent` distinguish feasibility, optimizer status and a relaxed lower bound for retaining one more session. An inconclusive bound does not prove that another event fits.

## Model and limits

[Placement model](lib/solve.js) · [Independent checker](lib/audit.js) · [Cost bound](lib/bound.js)

A binary variable represents each permitted event, room and start combination. Shared constraints cover room occupancy, crowd, shifts, concurrent speakers or groups and budget. Volunteers with identical remaining availability share an integer count for each eligible multi-block start. Processing sessions by start time lets Relay assign individual people for the full continuous interval. Single-block sessions use remaining people on shift. Matching favors returning crews, then balances workload. Every named assignment is audited.

The objective maximizes retained count, then retained priority. The final tie-break weighs each charge against the remaining budget per pending event, alongside moving a session, room fit and delay. Moving a previously assigned session carries a larger room penalty than changing an initial preference. The total penalty is smaller than one scaled priority point. Each step uses only current information. The cost comparison in **See the calculation** is a lower bound given the commitments already made. An independent pass reconstructs resource usage, verifies locks and arithmetic, and checks the change records. Validation errors return HTTP 400 on the Node API. Internal audit failures block release of a plan.

A cut below already committed spend is impossible to satisfy. Relay suspends new spending and flags the shortfall. A room closure, cancellation or absence that interrupts a running multi-block session requires splitting that session first. The model assumes fixed headcounts, interchangeable volunteers, no travel time, no partial credit and no nonrefundable charges for cancelled future events. Each requested block must cover any setup time.

The input limits are 80 events, 25 venues, 20 blocks, 200 volunteers and 20 updates. Node accepts 512 KiB of JSON. The exact optimizer uses at most 18,000 variables and an estimated 200,000 constraint coefficients. Larger models go directly to the [backup planner](lib/recovery.js). It tries five placement orders, reserving room, crew and budget as it goes. It also runs on timeouts and compares its candidates with any valid solver assignment. The time budget per solve is at most 2.5 seconds, reduced for long replays.

A size-limited or time-limited plan must still pass the checker. Relay labels these results separately because a better schedule may exist. The field `planSource` identifies solver, fallback or fixed decisions. Adding incidents in the browser preserves the displayed history. Importing a saved input recalculates the entire timeline, so a time-limited result may vary. Optimality applies only to the modeled objective.

## Evidence and disclosure

The suite has 62 tests, including [budget regressions](test/budget-efficiency.test.js), [multi-block and size limits](test/scale.test.js) and a [speaker control test](test/speaker.test.js). The [browser worker test](test/browser-build.test.js) compares each of the five shipped examples and its replay with the Node engine.

- [Interface](test/interface.test.js), [incident form](test/incident-form.test.js), [timetable](test/grid.test.js) and [explanation](test/reason-review.test.js) regressions exercise selection retention, end-of-day states, simultaneous changes, multi-block spans and a forced trade-off where event count and priority both fall. UI unit tests use simulated controls. The release was also checked in a browser at 320, 390, 768 and 1280 CSS pixels.

- [Exhaustive comparison](test/oracle.test.js) enumerated 25,252 feasible schedules across 250 seeded single-block cases. Relay matched every best count and priority total. It retained 624 events against 562 for a first-feasible input-order baseline, winning on count in 61 cases.
- [A second exhaustive comparison](test/replay-oracle.test.js) enumerated 156,466 feasible schedules and named crews for 100 small multi-block scenarios. It matched event count and priority at all 500 stages, including speaker loss, room closure, staff absence and a funding cut. Each comparison fixes past events to the prior plan.
- [Recovery tests](test/review.test.js) cover missing or fractional solver results, timeouts, changing cancellation reasons, continuity across interactive updates, the end-of-day tally and tampered change records.
- [Stress tests](test/stress.test.js) replayed 40 variations of the 30-event festival across 240 snapshots. They check closures, staff absences, ledger deltas and locked history.
- [Boundary tests](test/planner.test.js) include one-rupee and one-seat differences, overlapping presenters, missing crew, corrupted records and replay. [HTTP](test/http.test.js) and [offline worker](test/browser-build.test.js) tests cover the delivery paths.
- These are local synthetic results. Klymb’s qualifying cases and fresh live cases were unavailable.

Built during the sprint with Codex. The project-specific code, generated fictional inputs, tests and interface were created for this entry. The pre-existing optimizer is [HiGHS through highs-js 1.16.1](https://github.com/ERGO-Code/highs-js), distributed under its [MIT license](THIRD_PARTY.md). The compiler script embeds it in the browser build. Runtime decisions use optimization, with no external model or API calls. See [PROMPTS.md](PROMPTS.md) for the development record.
