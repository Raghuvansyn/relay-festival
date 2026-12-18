# Relay · Festival control

[Open the live planner](https://raghuvansyn.github.io/relay-festival/) · [AI build log](PROMPTS.md) · [Festival input](examples/festival.json) · [Workshop input](examples/workshop.json)

**Klymb Vibe Code Hackathon 2026 · Problem 3, The Crisis Manager**
The question Relay answers is how much of a festival can still go ahead after rooms, speakers and funding disappear. It returns a schedule with named volunteer IDs, a reconciled budget and a separate change log after every disruption.

**Deployed revision** — [v1.0.2](https://github.com/Raghuvansyn/relay-festival/commit/v1.0.2). GitHub Pages serves the checked-in `docs/` directory from that revision. The UI and solver run in the browser, including offline after saving the HTML file. No sign-in, analytics, API keys or paid services.

## Try it in one minute

1. Start with **Pulse Fest**. Click **Initial plan**, then **Two rooms closed**. Five events move. Scroll to North Hall and open **Music workshop** to check its 200 attendees, 220 seats and crew.
2. Click **Sponsor withdraws**. The budget drops to ₹3,50,000. Fourteen completed events stay locked. **See the calculation** shows why keeping 28 would cost at least ₹3,68,850.
3. Open the cancelled **Band battle** in the change log. Choose **Try protecting this event**. The band returns, the closing concert drops out, and total spend changes to ₹3,49,350. Click **Undo** to restore the original.
4. Choose **Workshop rescue** to test the organizer’s example. The open 120-seat lab cannot hold 200 people. The 220-seat hall works. Close that hall with **Add incident** to see the cancellation.
5. Use **Open case** for another JSON input, **Crew** for unassigned IDs, and **Export plan** for a complete replayable record. All inputs in this repository are fictional.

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

The optional Node server provides `POST /api/crisis-manager` and `GET /health`. GitHub Pages hosts the browser planner only. Judges can use **Open case** to run fresh cases directly on the live site. The [public brief](https://www.klymb.ai/hackathons/klymb-vibe-code#problems) specified the output for this problem without prescribing an input wire format. The JSON contract below is Relay’s own.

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

- `speaker_cancel` or `cancel_event` with `event` or `speaker` withdraws the corresponding unstarted sessions.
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

A binary variable selects each permitted event, room and start combination. Shared constraints cover room occupancy, crowd, shifts, concurrent speakers or groups and budget. Multi-block sessions select the same people across their entire duration. For single blocks, total available headcount is sufficient because roles are interchangeable. Matching first preserves returning crews and then favors the least-loaded available people.

The objective maximizes retained count, then retained priority. The final tie-break blends cost, changes to prior placements, room fit and delay. Combined penalties are smaller than one priority point. Each update is solved using current information only. An independent pass reconstructs resource usage, verifies locks and arithmetic, and checks the change records. Validation errors return HTTP 400 on the Node API. Internal audit failures block release of a plan.

A cut below already committed spend is impossible to satisfy. Relay suspends new spending and flags the shortfall. A room closure, cancellation or absence that interrupts a running multi-block session requires splitting that session first. The model assumes fixed headcounts, interchangeable volunteers, no travel time, no partial credit and no nonrefundable charges for cancelled future events. Each requested block must cover any setup time.

The normal limits are 80 events, 25 venues, 20 blocks, 200 volunteers, 20 updates and 18,000 binary variables. Node accepts 512 KiB of JSON. The time budget per solve is at most 2.5 seconds, reduced for long replays. On a time limit, the [backup planner](lib/recovery.js) tries five placement orders and compares verified candidates with the solver’s best feasible assignment. A time-limited result must still pass the checker and is labeled separately. The field `planSource` identifies solver, fallback or fixed decisions. Adding incidents in the browser preserves the displayed history. Importing a saved input recalculates the entire timeline, so a time-limited result may vary. Optimality applies only to the modeled objective.

## Evidence and disclosure

- [Exhaustive comparison](test/oracle.test.js) enumerated 25,252 feasible schedules across 250 seeded single-block cases. Relay matched every best count and priority total. It retained 624 events against 562 for a first-feasible input-order baseline, winning on count in 61 cases.
- [A second exhaustive comparison](test/replay-oracle.test.js) enumerated 156,466 feasible schedules and named crews for 100 small multi-block scenarios. It matched event count and priority at all 500 stages, including speaker loss, room closure, staff absence and a funding cut. Each comparison fixes past events to the prior plan.
- [Recovery tests](test/review.test.js) cover missing or fractional solver results, timeouts, changing cancellation reasons, continuity across interactive updates, the end-of-day tally and tampered change records.
- [Stress tests](test/stress.test.js) replayed 40 variations of the 30-event festival across 240 snapshots. They check closures, staff absences, ledger deltas and locked history.
- [Boundary tests](test/planner.test.js) include one-rupee and one-seat differences, overlapping presenters, missing crew, corrupted records and replay. [HTTP](test/http.test.js) and [offline worker](test/browser-build.test.js) tests cover the delivery paths.
- These are local synthetic results. Klymb’s qualifying cases and fresh live cases were unavailable.

Built during the sprint with Codex. The project-specific code, generated fictional inputs, tests and interface were created for this entry. The pre-existing optimizer is [HiGHS through highs-js 1.16.1](https://github.com/ERGO-Code/highs-js), distributed under its [MIT license](THIRD_PARTY.md). The compiler script embeds it in the browser build. Runtime decisions use optimization, with no external model or API calls. See [PROMPTS.md](PROMPTS.md) for the development record.
