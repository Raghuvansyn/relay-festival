'use strict';
const $ = (s) => document.querySelector(s),
  content = $('#content'),
  panel = $('#panel');
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const money = (v) => `${v < 0 ? '−' : ''}₹${Math.abs(v).toLocaleString('en-IN')}`;
const noun = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const options = (arr, value) =>
  arr
    .map(
      ([id, label]) =>
        `<option value="${esc(id)}" ${String(id) === String(value) ? 'selected' : ''}>${esc(label)}</option>`
    )
    .join('');
const btn = (act, text, cls = 'btn') =>
  `<button type="button" class="${cls}" data-action="${act}">${text}</button>`;
const meter = (n, cap) =>
  `<div class="meter"><i class="${cap && n / cap > 0.95 ? 'tight' : ''}" style="width:${cap ? Math.min(100, (n * 100) / cap) : 0}%"></i></div>`;
let data,
  answer,
  step = 0,
  tab = 'schedule',
  sample = '0',
  timer,
  working = false,
  worker,
  history = [];
const current = () => answer.snapshots[step];
const roomName = (id) => data.venues.find((v) => v.id === id)?.name ?? id;
const eventIndex = (id) => current().schedule.findIndex((r) => r.eventId === id);
const act = (name, index) => `data-action="${name}" data-i="${index}"`;
function toast(msg, delay = 3000) {
  clearTimeout(timer);
  $('#toast').textContent = msg;
  $('#toast').hidden = !msg;
  if (msg && delay) timer = setTimeout(() => toast(''), delay);
}
function modal(title, body) {
  panel.innerHTML = `<div class="sectionhead"><h2 id="dialogHeading">${esc(title)}</h2><button data-action="close" class="close" aria-label="Close dialog">×</button></div><div class="dialogbody">${body}<p class="error" role="alert"></p></div>`;
  if (!panel.open) panel.showModal();
  panel.scrollTop = 0;
}
function message(msg) {
  if (panel.open && $('.error')) $('.error').textContent = msg;
  else if (!answer) content.innerHTML = `<p class="alert warn">${esc(msg)}</p>`;
  else toast(msg, 6000);
}
function compute(raw, mode = 'custom', remember = false) {
  if (working) return;
  working = true;
  content.inert = true;
  content.setAttribute('aria-busy', 'true');
  $('#save').disabled = $('#load').disabled = true;
  if (panel.open) $('.error').textContent = 'Checking the schedule…';
  else toast('Checking rooms, funding and crew…', 0);
  const finish = () => {
    working = false;
    content.inert = false;
    content.setAttribute('aria-busy', 'false');
    $('#save').disabled = !answer;
    $('#load').disabled = false;
    toast('');
  };
  try {
    if (!worker) {
      const uri = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      worker = new Worker(uri);
      URL.revokeObjectURL(uri);
    }
    worker.onerror = () => {
      worker.terminate();
      worker = null;
      finish();
      message('Unable to start the optimizer. Use a modern browser with WebAssembly enabled.');
    };
    worker.onmessage = ({ data: response }) => {
      if (response.error) {
        finish();
        if (answer) render();
        message(response.error);
        return;
      }
      if (remember) history.push({ data, answer, step, sample });
      else history = [];
      if (history.length > 10) history.shift();
      data = response.input;
      answer = response.value;
      sample = String(mode);
      step = answer.snapshots.length - 1;
      tab = 'schedule';
      panel.close();
      finish();
      render();
    };
    worker.postMessage({ raw, prefix: remember ? answer.snapshots.slice(0, step + 1) : undefined });
  } catch (err) {
    finish();
    message(err.message);
  }
}
function download(value, file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' })
  );
  a.download = file;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
function render() {
  const r = current(),
    n = data.events.length,
    verified = r.audit.passed,
    latest = step === answer.snapshots.length - 1;
  const facts = [
    [
      'Events retained',
      `${r.retained}<span> / ${n}</span>`,
      `${r.completed} completed · ${r.retained - r.completed} upcoming or live`,
    ],
    ['Planned spend', money(r.totalSpend), `${money(r.budget)} budget${meter(r.totalSpend, r.budget)}`],
    [
      r.remainingFunds < 0 ? 'Funding gap' : 'Funds remaining',
      money(Math.abs(r.remainingFunds)),
      `${money(r.committed)} locked in`,
    ],
    [
      'This update',
      r.changes.some((c) => c.type === 'restored')
        ? `${r.changes.filter((c) => c.type === 'restored').length}<span> back</span> &nbsp;${r.impact.cancellations}<span> out</span>`
        : r.changes.length && r.changes.every((c) => c.type === 'restaffed')
          ? `${r.changes.length}<span> restaffed</span>`
          : `${r.impact.moves}<span> moved</span> &nbsp;${r.impact.cancellations}<span> out</span>`,
      step === 0
        ? 'Compared with requested slots'
        : `${r.impact.spendDelta > 0 ? '+' : ''}${money(r.impact.spendDelta)} change in spend`,
    ],
  ];
  content.innerHTML = `<div class="intro"><div><div class="kicker">Operations / ${sample === 'custom' ? 'Custom scenario' : 'Demo scenario'}</div>
    <div class="heading"><h1>${esc(data.name)}</h1><button data-action="audit" class="pill ${verified ? '' : 'warn'}">${verified ? '✓ Checks passed' : '! Review required'}</button></div>
    <p class="sub">${data.attendees.toLocaleString('en-IN')} attendees &nbsp;·&nbsp; ${noun(data.venues.length, 'venue')} &nbsp;·&nbsp; ${noun(data.volunteers.length, 'volunteer')} &nbsp;·&nbsp; ${noun(n, 'event')}</p></div>
    <div class="tools"><select id="scenario" aria-label="Choose scenario">${options([['0', 'Pulse Fest'], ['1', 'Workshop rescue'], ...(sample === 'custom' ? [['custom', 'Custom case']] : [])], sample)}</select>
    ${history.length ? btn('undo', 'Undo') : ''}${btn('incident', '+ Add incident', 'btn primary')}</div></div>
    <nav class="timeline" aria-label="Incident timeline">${answer.snapshots
      .map(
        (
          s,
          i
        ) => `<button ${act('step', i)} class="step ${step === i ? 'active' : ''}" aria-pressed="${step === i}">
    <span class="topline"><span class="num">${String(i).padStart(2, '0')}</span><strong>${esc(s.label)}</strong></span>
    <small>${s.retained}/${n} kept · ${money(s.totalSpend)}</small></button>`
      )
      .join('')}</nav>
    ${!verified ? `<div class="alert warn">${esc(r.audit.violations.join(' · '))}. The current schedule needs review.</div>` : ''}
    ${r.solverStatus !== 'Optimal' && verified ? `<div class="alert warn">Time limit reached. ${r.planSource === 'fallback' ? 'The backup planner supplied this schedule.' : 'The solver returned a partial result.'} It passed the checks. A better schedule may exist.</div>` : ''}
    ${r.protection ? `<div class="alert hint">${esc(r.protection.eventId)} ${r.protection.achieved ? 'protected' : 'could not be protected'}. ${r.impact.retainedDelta} net change in events kept.</div>` : ''}
    <section class="metrics">${facts.map(([label, v, note]) => `<div class="metric"><div class="label">${label}</div><div class="val">${v}</div><p>${note}</p></div>`).join('')}</section>
    <div class="workspace"><section class="board"><div class="tabs">${[
      ['schedule', 'Schedule'],
      ['events', 'Events'],
      ['crew', 'Crew'],
    ]
      .map(
        ([id, label]) =>
          `<button data-action="tab" aria-label="${label}" data-tab="${id}" class="tab ${tab === id ? 'on' : ''}" aria-pressed="${tab === id}">${label}${id === 'events' ? `<span>${n}</span>` : ''}</button>`
      )
      .join('')}</div>
    <div id="view">${tab === 'schedule' ? grid(r) : tab === 'crew' ? crew(r) : eventList()}</div></section>
    <aside class="rail"><div class="sectionhead"><h2>Change log</h2><span class="mono">Step ${String(step).padStart(2, '0')}</span></div>
    <div class="summary"><strong>${esc(r.label)}</strong><div class="sub">${r.afterSlot ? 'After ' + esc(r.afterSlot) + ' · ' : ''}${r.completed} completed · ${noun(r.changes.length, 'change')}</div></div>
    ${
      r.changes
        .map(
          (
            c
          ) => `<button ${act('event', eventIndex(c.eventId))} class="entry"><div class="row"><span class="tag ${c.type === 'cancelled' ? 'lost' : 'moved'}">${esc(c.type)}</span><small>${esc(c.eventId)}</small></div>
      <strong>${esc(r.schedule[eventIndex(c.eventId)].name)} ↗</strong><p>${esc(c.reason)}</p>${c.type === 'moved' ? `<div class="sub">${esc(roomName(c.from.venue) || 'Open')} ${esc(c.from.slot)} → ${esc(roomName(c.to.venue))} ${esc(c.to.slot)}</div>` : ''}${step && c.costDelta ? `<div class="sub">${money(Math.abs(c.costDelta))} ${c.costDelta > 0 ? 'added' : 'released'}</div>` : ''}</button>`
        )
        .join('') || '<p class="note">No venue, slot or crew changes were needed.</p>'
    }
    ${boundNote(r)}
    <div class="note">${!step && latest ? 'Add an incident to test a new plan.' : latest ? 'Select a previous step to review the decisions.' : 'You are viewing an earlier plan. New incidents branch from this step.'}<br><br>${r.nextEvent.cause === 'budget' && r.audit.passed ? '' : btn('audit', 'View checks ↗', 'soft')}</div></aside></div>`;
  const timeline = $('.timeline'),
    selected = $('.step.active');
  if (selected)
    timeline.scrollLeft =
      selected.offsetLeft - timeline.offsetLeft - (timeline.clientWidth - selected.offsetWidth) / 2;
  if (selected && timeline.scrollHeight > timeline.clientHeight)
    timeline.scrollTop = selected.offsetTop - timeline.offsetTop;
  if (tab === 'events') filterList();
}
function grid(r) {
  const slots = data.slots;
  const cells = data.venues
    .map((v) => {
      const items = slots.map((s) => {
        const a = r.schedule.find((a) => a.venue === v.id && a.slots.includes(s));
        if (!a) {
          const closed =
            !v.slots.includes(s) ||
            data.updates.slice(0, step).some((u) => u.venues?.includes(v.id) && u.slots.includes(s));
          return `<div class="cell ${closed ? 'closed' : ''}">${closed ? 'Closed' : ''}</div>`;
        }
        const e = data.events[eventIndex(a.eventId)];
        const style = a.locked
          ? 'done'
          : a.slot !== e.slot || (e.venue && e.venue !== a.venue)
            ? 'moved'
            : 'live';
        return `<button ${act('event', eventIndex(a.eventId))} class="cell ${style}" title="${esc(a.name)} · ${esc(v.name)} · ${esc(s)}"><span>${esc(a.name)}</span><small>${a.attendance} seats · ${a.staffing.length} crew</small></button>`;
      });
      return `<div class="cell room"><b>${esc(v.name)}</b><small>${v.capacity} seats</small></div>${items.join('')}`;
    })
    .join('');
  return `<div class="legend">${[
    ['live', 'Planned'],
    ['moved', 'Moved'],
    ['done', 'Locked'],
    ['closed', 'Closed'],
  ]
    .map(([cls, label]) => `<span><i class="swatch ${cls}"></i>${label}</span>`)
    .join('')}<em>Select an event for details</em></div>
    <div class="scroll" tabindex="0" aria-label="Timetable, scroll horizontally to see all times"><div class="grid" style="--n:${slots.length}"><div class="slot room">Venue</div>${slots.map((s) => `<div class="slot">${esc(s)}</div>`).join('')}${cells}</div></div>`;
}
function crew(r) {
  return `<div class="shifts">${r.shifts
    .map(
      (
        s
      ) => `<article class="shift"><div class="statline"><h3>${esc(s.slot)}</h3><span class="mono">${s.assigned}/${s.available} on duty</span></div>
  ${meter(s.assigned, s.available)}<p>${s.unassigned.length} available · ${s.attendance} guests</p><p class="note">${s.unassigned.map(esc).join(', ') || 'No spare crew on this shift.'}</p></article>`
    )
    .join('')}</div>`;
}
function eventList() {
  return `<div class="toolbar"><input type="search" placeholder="Search name, room or ID" aria-label="Search events" id="query"><select aria-label="Filter status" id="filter">${options(
    [
      ['all', 'All events'],
      ['cancelled', 'Cancelled'],
      ['scheduled', 'Scheduled'],
      ['completed', 'Completed'],
      ['in_progress', 'In progress'],
    ],
    'all'
  )}</select></div><div class="scroll" id="rows"></div>`;
}
function filterList() {
  const q = $('#query').value.toLowerCase(),
    status = $('#filter').value;
  $('#rows').innerHTML =
    current()
      .schedule.map((a, i) => {
        if (
          (status !== 'all' && a.status !== status) ||
          ![a.name, a.eventId, roomName(a.venue)].join(' ').toLowerCase().includes(q)
        )
          return '';
        return `<button ${act('event', i)} class="line"><span><b>${esc(a.name)}</b><small>${esc(a.eventId)} · Priority ${a.priority}</small></span><span>${esc(roomName(a.venue) || 'Unassigned')}<small>${esc(a.slot || '—')}</small></span><span>${money(a.cost)}<small>${a.staffing.length} crew</small></span><span class="tag ${a.locked ? 'done' : a.slot ? 'live' : 'lost'}">${esc(a.status.replace('_', ' '))}</span></button>`;
      })
      .join('') || '<p class="detail">No events match these filters.</p>';
}

function facts(items) {
  return `<dl>${items.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
}
function detail(i) {
  const r = current(),
    a = r.schedule[i],
    e = data.events[i],
    v = data.venues.find((v) => v.id === a.venue);
  const change = answer.snapshots
    .slice(0, step + 1)
    .reverse()
    .flatMap((s) => s.changes)
    .find((c) => c.eventId === e.id);
  const revoked = data.updates.slice(0, step).some((u) => u.events?.includes(e.id));
  modal(
    a.name,
    `<h3>${esc(a.eventId)} · ${esc(a.status.replace('_', ' '))}</h3>
    ${a.reason || change ? `<p class="hint">${esc(a.reason || change.reason)}</p>` : ''}
    ${facts([
      ['Requested', `${e.slot} · ${roomName(e.venue) || 'Any room'}`],
      ['Assigned', a.slot ? `${a.slots.join(' / ')} · ${v.name}` : 'None'],
      ['Attendance', `${a.attendance} guests${v ? ' / ' + v.capacity + ' seats' : ''}`],
      ['Priority', e.priority],
      ['Crew', `${a.staffing.length} assigned / ${e.staff} required`],
      ['Volunteer IDs', a.staffing.join(', ') || '—'],
      ['Event + venue', a.slot ? money(e.cost) + ' + ' + money(v.cost * e.duration) : 'No charge'],
      ['Total', money(a.cost)],
    ])}
    ${a.locked ? '<p>This session has started. Its assignment and cost are locked.</p>' : revoked ? '<p>The organizer has withdrawn this session.</p>' : !a.slot ? `<p>Try protecting this event. Relay will put it first while enforcing all constraints. You can undo the comparison.</p><div class="controls"><button ${act('protect', i)} class="btn primary">Try protecting this event</button></div>` : ''}`
  );
}
function boundNote(r) {
  const b = r.nextEvent;
  if (!r.audit.passed || r.retained === data.events.length) return '';
  if (b.cause === 'budget')
    return `<div class="proof"><h3>Why stop at ${r.retained}?</h3><p>Keeping ${b.target} would cost at least <b>${money(b.minimum)}</b>, even ignoring scheduling conflicts. That’s ${money(b.gap)} over budget.</p>${btn('audit', 'See the calculation ↗', 'soft')}</div>`;
  if (b.cause === 'inventory' && b.upperLimit === r.retained)
    return '<div class="proof"><h3>No other session fits</h3><p>Every remaining event was withdrawn, has no future slot or lacks a suitable open room.</p></div>';
  return '';
}
function auditView() {
  const r = current(),
    a = r.audit;
  modal(
    'Plan verification',
    `<h3>${esc(r.label)}</h3>
    <p>${a.passed ? 'The independent checker found no constraint violations.' : esc(a.violations.join(' · '))}</p>
    ${facts([
      ['Solver', r.solverStatus],
      ['Event records', a.eventsChecked],
      ['Shifts checked', a.shiftsChecked],
      ['Completed', r.completed],
      ['Priority retained', r.priorityKept + ' / ' + data.events.reduce((n, e) => n + e.priority, 0)],
      ['Locked charges', money(r.committed)],
      ['Upcoming charges', money(r.totalSpend - r.committed)],
      ['Available budget', money(r.budget)],
      ['Balance', money(r.remainingFunds)],
    ])}
    ${
      r.nextEvent.cause === 'budget' && r.audit.passed
        ? `<h3>Cost floor for ${r.nextEvent.target} events</h3><p>Start with ${money(r.committed)} in locked charges. Take the ${r.nextEvent.cheapest.length} cheapest upcoming events at their lowest available room rates. Even allowing double bookings and ignoring staffing, they require at least ${money(r.nextEvent.minimum - r.committed)} more.</p><details><summary>Show minimum charges by event</summary>${facts(
            r.nextEvent.cheapest
              .map((a) => [a.eventId, money(a.cost)])
              .concat([
                ['Including locked costs', money(r.nextEvent.minimum)],
                ['Minimum shortfall', money(r.nextEvent.gap)],
              ])
          )}</details>`
        : ''
    }
    <p>Checks cover room size and availability, shifts, shared speakers, audience limits, double bookings, cost totals, locked sessions and change records.</p>
    <p class="hint">“Optimal” means the solver reached the best objective for these inputs and rules. It does not predict a judging score.</p>`
  );
}
function editor() {
  const draft = answer ? (sample === 'custom' ? data : samples[Number(sample)]) : samples[0];
  modal(
    'Open a case',
    `<p>Paste JSON, edit this example or choose a file. Use fictional data only. Everything runs in this browser.</p>
    <label class="field">Scenario file<input id="file" type="file" accept="application/json,.json"></label>
    <label class="field">Scenario JSON<textarea id="json" spellcheck="false">${esc(JSON.stringify(draft, null, 2))}</textarea></label>
    <div class="controls">${btn('run', 'Run case', 'btn primary')}${btn('sample', 'Use workshop example')}${btn('input', 'Save input')}</div>
    <p class="note">The case needs a budget, ordered slots, venues, volunteers, events and any updates. Run replaces the current timeline. Export first to keep it.</p>`
  );
}
function incident() {
  const r = current();
  if (step >= 20) {
    message('Twenty updates reached. Open a new case to continue.');
    return;
  }
  const time = [['', 'Before opening'], ...data.slots.map((s) => [s, 'After ' + s])].slice(
    r.afterSlot ? data.slots.indexOf(r.afterSlot) + 1 : 0
  );
  modal(
    'Add an incident',
    `<p>Replan from <strong>${esc(r.label)}</strong>. Sessions already underway stay fixed. ${step < answer.snapshots.length - 1 ? 'This replaces later steps in the preview. Undo returns to the original timeline.' : ''}</p>
    <label class="field">Point in time<select id="when">${options(time, r.afterSlot ?? '')}</select></label>
    <label class="field">What happened?<select id="kind">${options(
      [
        ['close_venues', 'Venue closure'],
        ['set_budget', 'Budget changed'],
        ['speaker_cancel', 'Speaker cancelled'],
        ['volunteer_absent', 'Volunteer absent'],
        ['protect_event', 'Protect an event'],
        ['advance', 'Advance time'],
      ],
      'close_venues'
    )}</select></label>
    <div id="params"></div><div class="controls">${btn('apply', 'Replan festival', 'btn primary')}${btn('close', 'Cancel')}</div>`
  );
  fields();
}
function fields() {
  const kind = $('#kind').value,
    r = current(),
    after = $('#when').value,
    start = data.slots.indexOf(after) + 1;
  const candidates = r.schedule.filter(
    (a) =>
      (!a.slot || data.slots.indexOf(a.slot) >= start) &&
      !data.updates.slice(0, step).some((u) => u.events?.includes(a.eventId))
  );
  const activeRooms = data.venues.filter((v) =>
    v.slots
      .slice()
      .some(
        (s) =>
          data.slots.indexOf(s) >= start &&
          !data.updates.slice(0, step).some((u) => u.venues?.includes(v.id) && u.slots.includes(s))
      )
  );
  let field = '';
  const select = (label, items, multiple = false) =>
    `<label class="field">${label}<select id="param" ${multiple ? 'multiple size="5"' : ''}>${options(items, items[0]?.[0])}</select></label>`;
  if (kind === 'close_venues')
    field =
      select(
        'Rooms to close for the remaining day',
        activeRooms.map((v) => [v.id, v.name + ' · ' + v.capacity + ' seats']),
        true
      ) + '<p class="note">Select one or more rooms. Use ⌘ or Ctrl for multiple selections.</p>';
  else if (kind === 'set_budget')
    field = `<label class="field">New total budget in INR<input type="number" id="param" min="0" max="100000000" value="${r.budget}"></label><p class="note">Includes money already committed.</p>`;
  else if (kind === 'volunteer_absent')
    field = select(
      'Unavailable volunteer',
      data.volunteers.map((v) => [v.id, v.name])
    );
  else if (kind === 'advance') field = '<p>Select a completed time block above.</p>';
  else
    field = select(
      'Event',
      candidates.map((a) => [a.eventId, a.name + (a.slot ? ' · ' + a.slot : ' · currently out')])
    );
  $('#params').innerHTML = field;
}
function branch(update) {
  compute({ ...data, updates: [...data.updates.slice(0, step), update] }, 'custom', true);
}
function applyIncident() {
  const type = $('#kind').value,
    afterSlot = $('#when').value || null,
    control = $('#param'),
    value = control?.value;
  if (type !== 'advance' && !value) return message('Pick an available resource, event or budget.');
  const u = { type, afterSlot };
  if (type === 'close_venues') {
    u.venues = [...control.selectedOptions].map((o) => o.value);
    u.label = noun(u.venues.length, 'room') + ' closed';
  }
  if (type === 'volunteer_absent') {
    u.volunteer = value;
    u.label = 'Crew absence';
  }
  if (type === 'set_budget') {
    u.budget = Number(value);
    u.label = 'Revised budget';
  }
  if (type === 'advance') {
    if (!afterSlot) return message('Choose a time block first.');
    u.label = 'Advance time';
  }
  if (type === 'speaker_cancel' || type === 'protect_event') {
    u.event = value;
    u.label = type === 'protect_event' ? 'Protected event' : 'Speaker cancelled';
  }
  branch(u);
}
function guide() {
  modal(
    'How Relay works',
    `<h3>Replay a festival</h3><p>Select a step to compare the plan before and after a disruption. Inspect any event to see its room, cost and crew. The Crew tab shows spare volunteers by shift.</p>
    <h3>Test a change</h3><p>Add an incident or open your own JSON case. Select a cancelled event to see whether prioritizing it would displace another. Undo returns to the previous timeline.</p>
    <h3>Decision rules</h3><p>Relay maximizes event count, then total priority, then favors cost savings, fewer moves and good room fit. Protecting one event moves it to the first priority for that step. Capacity, shifts, speaker conflicts and budget remain binding.</p>
    <h3>What gets counted</h3><p>Retained includes finished, running and scheduled events. Completed only counts blocks that have ended. A block is a distinct time interval. Venue charges apply per block. Volunteers have interchangeable skills within their shifts.</p>
    <h3>Test evidence</h3><p>On 250 seeded small scenarios the planner matched exhaustive search for event count and priority. This local benchmark covers single-block events. Fresh cases may differ.</p>
    <p class="hint">Runs in your browser with the HiGHS mixed-integer solver. No account, keys or network connection are needed once loaded.</p>`
  );
}
document.addEventListener('click', (ev) => {
  const button = ev.target.closest('button[data-action]');
  if (!button) return;
  const { action, i } = button.dataset;
  if (action === 'close') {
    panel.close();
    return;
  }
  if (working) return;
  switch (action) {
    case 'step':
      step = Number(i);
      render();
      $('.step.active')?.focus({ preventScroll: true });
      break;
    case 'tab':
      tab = button.dataset.tab;
      render();
      $('.tab.on')?.focus({ preventScroll: true });
      break;
    case 'event':
      detail(Number(i));
      break;
    case 'guide':
      guide();
      break;
    case 'audit':
      auditView();
      break;
    case 'export':
      download({ ...answer, input: data, selectedStep: step }, 'relay-plan.json');
      toast('Plan and all steps exported');
      break;
    case 'import':
      editor();
      break;
    case 'incident':
      incident();
      break;
    case 'apply':
      applyIncident();
      break;
    case 'protect':
      branch({ type: 'protect_event', event: data.events[Number(i)].id, label: 'Protected event' });
      break;
    case 'undo': {
      const prev = history.pop();
      if (!prev) return;
      ({ data, answer, step, sample } = prev);
      tab = 'schedule';
      render();
      break;
    }
    case 'sample':
      $('#json').value = JSON.stringify(samples[1], null, 2);
      break;
    case 'run':
    case 'input': {
      try {
        const str = $('#json').value;
        if (new Blob([str]).size > 5242880) throw new Error('Use a file under 5 MiB.');
        const obj = JSON.parse(str),
          raw = obj?.input ?? obj;
        if (new Blob([JSON.stringify(raw)]).size > 524288)
          throw new Error('Use a scenario under 512 KiB.');
        if (action === 'input') download(raw, 'relay-input.json');
        else compute(raw);
      } catch (err) {
        message(err.message);
      }
      break;
    }
  }
});
document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'scenario' && t.value !== 'custom') compute(samples[Number(t.value)], t.value);
  if (t.id === 'filter') filterList();
  if (t.id === 'kind' || t.id === 'when') fields();
  if (t.id === 'file' && t.files[0]) {
    try {
      if (t.files[0].size > 5242880) throw new Error('File exceeds 5 MiB.');
      const obj = JSON.parse(await t.files[0].text());
      $('#json').value = JSON.stringify(obj?.input ?? obj, null, 2);
      $('.error').textContent = '';
    } catch (err) {
      message(err.message);
    }
  }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'query') filterList();
});
compute(samples[0], '0');
