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
  savedCustom,
  filters = { query: '', status: 'all' },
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
  else $('.close').focus({ preventScroll: true });
  panel.scrollTop = 0;
}
function message(msg) {
  if (panel.open && $('.error')) {
    $('.error').textContent = msg;
    $('.error').scrollIntoView({ block: 'nearest' });
  } else if (!answer) content.innerHTML = `<p class="alert warn">${esc(msg)}</p>`;
  else toast(msg, 6000);
}
// Keep the last custom timeline in this tab without saving scenario data on disk.
function viewState() {
  return { data, answer, step, sample, tab, filters, lastSelection };
}
function restore(view) {
  ({ data, answer, step, sample, tab, filters, lastSelection } = view);
  render();
}
function chooseScenario(value) {
  if (working) return;
  if (value === 'custom' && savedCustom) {
    history = savedCustom.history;
    restore(savedCustom.view);
    savedCustom = undefined;
  } else if (value !== 'custom') compute(samples[Number(value)], value);
}
function compute(raw, mode = 'custom', remember = false, { selectedStep, selection } = {}) {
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
      if (mode !== 'custom' && sample === 'custom') {
        savedCustom = { view: viewState(), history };
      }
      if (remember || (mode === 'custom' && sample === 'custom')) history.push(viewState());
      else history = [];
      if (history.length > 10) history.shift();
      if (!remember) {
        filters = { query: '', status: 'all' };
        lastSelection = selection;
      }
      data = response.input;
      answer = response.value;
      sample = String(mode);
      step =
        Number.isInteger(selectedStep) &&
        selectedStep >= 0 &&
        selectedStep < answer.snapshots.length
          ? selectedStep
          : answer.snapshots.length - 1;
      if (!remember) tab = 'schedule';
      panel.close();
      finish();
      render();
      // On a phone an event can be opened from the log well below the summary.
      if (remember && $('.decision').getBoundingClientRect().top < 0)
        $('.metrics').scrollIntoView({ block: 'start' });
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
function changeCounts(changes) {
  const counts = { moved: 0, restored: 0, cancelled: 0, restaffed: 0 };
  for (const c of changes) counts[c.type]++;
  return Object.entries(counts).filter(([, count]) => count);
}
function changeMetric(counts) {
  const labels = { moved: 'moved', restored: 'back', cancelled: 'out', restaffed: 'restaffed' };
  const items = counts.length ? counts : [['none', 0]];
  return items
    .map(
      ([type, count]) =>
        `<span class="count-item">${count}<span> ${labels[type] ?? 'changes'}</span></span>`
    )
    .join(' ');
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
    [
      'Planned spend',
      money(r.totalSpend),
      `${money(r.budget)} budget${meter(r.totalSpend, r.budget)}`,
    ],
    [
      r.remainingFunds < 0 ? 'Funding gap' : 'Funds remaining',
      money(Math.abs(r.remainingFunds)),
      `${money(r.committed)} locked in`,
    ],
    [
      'This update',
      changeMetric(changeCounts(r.changes)),
      step === 0
        ? 'Compared with requested rooms and times'
        : `${r.impact.spendDelta > 0 ? '+' : ''}${money(r.impact.spendDelta)} change in spend`,
    ],
  ];
  content.innerHTML = `<div class="intro"><div><div class="kicker">Operations / ${sample === 'custom' ? 'Custom scenario' : 'Demo scenario'}</div>
    <div class="heading"><h1>${esc(data.name)}</h1><button data-action="audit" class="pill ${verified ? '' : 'warn'}">${verified ? '✓ Checks passed' : '! Review required'}</button></div>
    <p class="sub">${data.attendees.toLocaleString('en-IN')} attendees &nbsp;·&nbsp; ${noun(data.venues.length, 'venue')} &nbsp;·&nbsp; ${noun(data.volunteers.length, 'volunteer')} &nbsp;·&nbsp; ${noun(n, 'event')}</p></div>
    <div class="tools"><select id="scenario" aria-label="Choose scenario">${options([...samples.map((s, i) => [i, s.name]), ...(sample === 'custom' || savedCustom ? [['custom', sample === 'custom' ? 'Custom case' : 'Last custom case']] : [])], sample)}</select>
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
    ${r.solverStatus !== 'Optimal' && verified ? `<div class="alert warn">${r.solverStatus === 'Model size limit' ? 'This case exceeded the exact solver’s size limit.' : 'Time limit reached.'} ${r.planSource === 'fallback' ? 'The backup planner supplied this schedule.' : 'The solver returned a partial result.'} It passed the checks. A better schedule may exist.</div>` : ''}
    <section class="metrics">${facts.map(([label, v, note], i) => `<div class="metric"><div class="label">${label}</div><div class="val${i === 3 ? ' counts' : ''}">${v}</div><p>${note}</p></div>`).join('')}</section>
    ${decision(r)}
    <div class="workspace"><section class="board"><div class="tabs">${[
      ['schedule', 'Schedule'],
      ['events', 'Events'],
      ['crew', 'Crew'],
    ]
      .map(
        ([id, label]) =>
          `<button data-action="tab" aria-label="${label}" data-tab="${id}" class="tab ${tab === id ? 'on' : ''}" aria-pressed="${tab === id}">${label}${id === 'events' ? `<span>${n}</span>` : ''}</button>`
      )
      .join('')}${btn('changes', 'Changes', 'tab jump')}</div>
    <div id="view">${tab === 'schedule' ? grid(r) : tab === 'crew' ? crew(r) : eventList()}</div></section>
    <aside class="rail"><div class="sectionhead"><h2 tabindex="-1">Change log</h2><span class="mono">Step ${String(step).padStart(2, '0')}</span></div>
    <div class="summary"><strong>${esc(r.label)}</strong><div class="sub">${r.afterSlot ? 'After ' + esc(r.afterSlot) + ' · ' : ''}${r.completed} completed · ${noun(r.changes.length, 'change')}</div></div>
    ${btn('back', 'Back to plan', 'soft jump')}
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
    <div class="note">${!step && latest ? 'Add an incident to test a new plan.' : latest ? 'Select a previous step to review the decisions.' : 'You are viewing an earlier plan. New incidents branch from this step.'}</div></aside></div>`;
  revealStep();
  if (tab === 'events') filterList();
}
function revealStep() {
  const timeline = $('.timeline'),
    selected = $('.step.active');
  if (!selected) return;
  const rect = selected.getBoundingClientRect(),
    frame = timeline.getBoundingClientRect();
  if (rect.bottom > frame.bottom) timeline.scrollTop += rect.bottom - frame.bottom;
  else if (rect.top < frame.top) timeline.scrollTop += rect.top - frame.top;
}
window.addEventListener('resize', revealStep);
function grid(r) {
  const slots = data.slots;
  const cells = data.venues
    .map((v) => {
      const eventAt = new Map();
      r.schedule.forEach((a, i) => {
        if (a.venue === v.id) for (const slot of a.slots) eventAt.set(slot, i);
      });
      const items = slots.map((s) => {
        const i = eventAt.get(s);
        if (i === undefined) {
          const closed =
            !v.slots.includes(s) ||
            data.updates
              .slice(0, step)
              .some((u) => u.venues?.includes(v.id) && u.slots.includes(s));
          return `<div class="cell ${closed ? 'closed' : ''}">${closed ? 'Closed' : ''}</div>`;
        }
        const a = r.schedule[i];
        // One card spans all occupied blocks, including the running part of a locked session.
        if (a.slot !== s) return '';
        const e = data.events[i];
        const style = a.locked
          ? 'done'
          : a.slot !== e.slot || (e.venue && e.venue !== a.venue)
            ? 'moved'
            : 'live';
        const count = a.slots.length;
        const span = count > 1 ? ` style="grid-column: span ${count}"` : '';
        const blocks =
          count > 1
            ? `<small>${count} blocks · ${esc(a.slot)} through ${esc(a.slots.at(-1))}</small>`
            : '';
        const title = esc(`${a.name} · ${v.name} · ${a.slots.join(' / ')}`);
        return `<button ${act('event', i)} class="cell ${style}"${span} title="${title}">
          <span class="session${count > 1 ? ' spanning' : ''}"><span>${esc(a.name)}</span>${blocks}<small>${a.attendance} seats · ${a.staffing.length} crew</small></span>
        </button>`;
      });
      return `<div class="cell room"><b>${esc(v.name)}</b><small>${v.capacity} seats</small></div>${items.join('')}`;
    })
    .join('');
  return `<div class="legend">${[
    ['live', 'Planned'],
    ['moved', 'Moved from request'],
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
  return `<div class="toolbar"><input type="search" placeholder="Search name, room or ID" aria-label="Search events" id="query" value="${esc(filters.query)}"><select aria-label="Filter status" id="filter">${options(
    [
      ['all', 'All events'],
      ['cancelled', 'Cancelled'],
      ['scheduled', 'Scheduled'],
      ['completed', 'Completed'],
      ['in_progress', 'In progress'],
    ],
    filters.status
  )}</select></div><div class="scroll" id="rows"></div>`;
}
function filterList() {
  filters = { query: $('#query').value, status: $('#filter').value };
  const q = filters.query.trim().toLowerCase(),
    status = filters.status;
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
      .join('') ||
    `<p class="detail">No events match these filters. ${btn('resetFilters', 'Clear filters', 'soft')}</p>`;
}

function facts(items) {
  return `<dl>${items.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
}
function detail(i) {
  const r = current(),
    a = r.schedule[i],
    e = data.events[i],
    v = data.venues.find((v) => v.id === a.venue);
  const changedAt = answer.snapshots
    .slice(0, step + 1)
    .findLast((s) => s.changes.some((c) => c.eventId === e.id));
  const change = changedAt?.changes.find((c) => c.eventId === e.id);
  const historical = changedAt && changedAt.step !== step && a.reason !== change.reason;
  const revoked = data.updates.slice(0, step).some((u) => u.events?.includes(e.id));
  const canProtect = !a.slot && step < 20 && eligibleEvent(a);
  modal(
    a.name,
    `<h3>${esc(a.eventId)} · ${esc(a.status.replace('_', ' '))}</h3>
    ${a.reason || (change && !historical) ? `<p class="hint">${esc(a.reason || change.reason)}</p>` : ''}
    ${historical ? `<p><strong>Step ${changedAt.step} · ${esc(changedAt.label)}</strong><br>${esc(change.reason)}</p>` : ''}
    ${facts([
      ['Requested', `${e.slot} · ${roomName(e.venue) || 'Any room'}`],
      ['Assigned', a.slot ? `${a.slots.join(' / ')} · ${v.name}` : 'None'],
      ['Attendance', `${a.attendance} guests${v ? ' / ' + v.capacity + ' seats' : ''}`],
      ['Priority', e.priority],
      ...(e.speaker ? [['Speaker', e.speaker]] : []),
      ['Crew', `${a.staffing.length} assigned / ${e.staff} required`],
      ['Volunteer IDs', a.staffing.join(', ') || '—'],
      ['Event + venue', a.slot ? money(e.cost) + ' + ' + money(v.cost * e.duration) : 'No charge'],
      ['Total', money(a.cost)],
    ])}
    ${a.locked ? '<p>This session has started. Its assignment and cost are locked.</p>' : revoked ? '<p>The organizer has withdrawn this session.</p>' : canProtect ? `<p>Give this event first choice <strong>for one replan only</strong>. All limits still apply. The next incident resets priority. ${step < answer.snapshots.length - 1 ? 'This replaces later steps in the preview. ' : ''}Undo restores the original plan.</p><div class="controls"><button ${act('protect', i)} class="btn primary">Try protecting this event</button></div>` : ''}`
  );
}
function decision(r) {
  const b = r.nextEvent;
  const counts = changeCounts(r.changes);
  const breakdown = counts.map(([type, count]) => count + ' ' + type).join(' · ');
  const prior = answer.snapshots[step - 1];
  let title = 'Why this plan',
    note = '',
    includeCounts = counts.length > 1;
  const action = r.audit.passed && b.cause === 'budget' ? 'See the calculation ↗' : '';
  const u = data.updates[step - 1];
  if (!r.audit.passed) {
    title = 'Funding gap';
    note = 'Started sessions are locked. New spending is suspended until the gap is covered.';
  } else if (r.protection) {
    const event = r.schedule[eventIndex(r.protection.eventId)];
    const lost = r.changes
      .filter((c) => c.type === 'cancelled')
      .map((c) => r.schedule[eventIndex(c.eventId)].name);
    const restored = r.changes.some((c) => c.eventId === event.eventId && c.type === 'restored');
    title = r.protection.achieved ? 'Protected for this step only' : 'Cannot protect';
    note = r.protection.achieved
      ? `${event.name} ${restored ? 'returns to' : 'stays in'} the plan. ${lost.length ? 'Displaced ' + lost.slice(0, 3).join(', ') + (lost.length > 3 ? ' and ' + (lost.length - 3) + ' more' : '') + '.' : 'No other event was dropped.'} Retained ${prior.retained} → ${r.retained} · Priority ${prior.priorityKept} → ${r.priorityKept}.`
      : event.reason;
    // The usual swap already names the restored and displaced sessions.
    if (r.protection.achieved && restored && r.changes.length === 1 + lost.length)
      includeCounts = false;
  } else if (b.cause === 'budget') {
    title = 'Why stop at ' + r.retained + '?';
    note = `Keeping ${noun(b.target, 'event')} would cost at least ${money(b.minimum)} with current commitments. That’s ${money(b.gap)} over budget.`;
  } else if (
    u?.type === 'advance' &&
    r.completed === r.retained &&
    r.afterSlot === data.slots.at(-1)
  ) {
    title = 'Final tally';
    note = `${r.completed} of ${data.events.length} events completed. ${money(r.totalSpend)} spent and ${money(r.remainingFunds)} left.`;
  } else if (u?.speaker) {
    const count = r.changes.filter(
      (c) => c.type === 'cancelled' && r.schedule[eventIndex(c.eventId)].speaker === u.speaker
    ).length;
    title = 'Speaker withdrawal';
    note = `${u.speaker} withdrew. ${noun(count, 'scheduled session')} cancelled. Completed sessions stay locked.`;
  } else if (r.changes.length === 1) {
    const c = r.changes[0];
    title = r.schedule[eventIndex(c.eventId)].name;
    note =
      c.reason +
      (c.type === 'moved' ? ' Now in ' + roomName(c.to.venue) + ' at ' + c.to.slot + '.' : '');
  } else if (u?.venues) {
    title = 'Room closures';
    note = `${breakdown || 'No changes needed'}. ${noun(r.completed, 'completed session')} stayed fixed.`;
    includeCounts = false;
  } else if (!step && r.impact.moves && r.retained === data.events.length) {
    const charges = r.schedule.map((a, i) => {
      const e = data.events[i],
        v = data.venues.find((v) => v.id === e.venue);
      return v ? v.cost * e.duration + e.cost - a.cost : 0;
    });
    const saving = charges.reduce((a, b) => a + b, 0);
    note =
      saving > 0 && data.events.every((e) => e.venue)
        ? `Room assignments cost ${money(saving)} less than the requested venues while keeping every event.`
        : 'Every event fits. The change log explains how the assignments differ from the requests.';
  } else if (
    b.cause === 'inventory' &&
    b.upperLimit === r.retained &&
    r.retained < data.events.length
  ) {
    note = 'Each remaining event was withdrawn, has no future slot or lacks a suitable open room.';
  } else if (r.retained === data.events.length) {
    note = `${r.retained === 1 ? 'The event fits' : 'All ' + r.retained + ' events fit'} the budget, room capacities and available shifts.`;
  } else {
    note =
      'Relay prioritizes event count, then priority. Open a cancelled event to explore the trade-off.';
  }
  if (includeCounts) note += ' ' + breakdown + '.';
  if (prior?.protection?.achieved && prior.protection.eventId !== r.protection?.eventId) {
    const previous = r.schedule[eventIndex(prior.protection.eventId)];
    if (!previous.locked) note += ` The previous priority override for ${previous.name} has ended.`;
  }
  return `<section class="decision" aria-label="Decision summary"><strong>${esc(title)}</strong><span>${esc(note)}</span>${action ? btn('calculation', action, 'soft') : ''}</section>`;
}
function fundingBars(r) {
  const b = r.nextEvent;
  if (b.cause !== 'budget' || !r.audit.passed) return '';
  const percent = (n) => (100 * n) / b.minimum;
  const line = (n, price, label) =>
    `<div class="row"><strong>${noun(n, 'event')} · ${label}</strong><span>${money(price)}</span></div><div class="cost-track"><i style="width:${percent(r.committed)}%"></i><i style="width:${percent(Math.min(price, r.budget) - r.committed)}%"></i><i style="width:${percent(Math.max(0, price - r.budget))}%"></i><b style="left:${percent(r.budget)}%"></b></div>`;
  return `<section class="funding"><h3>${money(r.budget)} budget</h3>${line(r.retained, r.totalSpend, 'planned')}${line(b.target, b.minimum, 'minimum')}<div class="key"><span>Locked</span><span>Upcoming</span><span>${money(b.gap)} over</span></div></section>`;
}
function calculationView() {
  const r = current(),
    b = r.nextEvent;
  if (b.cause !== 'budget' || !r.audit.passed) return;
  modal(
    'Budget calculation',
    `${fundingBars(r)}
    <h3>Why ${noun(b.target, 'event')} would exceed the budget</h3>
    <p>The line marks the budget. Even if rooms could host simultaneous events and staffing were unlimited, the ${b.cheapest.length} lowest remaining charges would add at least ${money(b.minimum - r.committed)}.</p>
    ${facts([
      ['Locked charges', money(r.committed)],
      ['Minimum new charges', money(b.minimum - r.committed)],
      ['Minimum total', money(b.minimum)],
      ['Budget', money(r.budget)],
      ['Minimum shortfall', money(b.gap)],
    ])}
    <details><summary>Show minimum charges by event</summary>${facts(
      b.cheapest.map((a) => [
        a.eventId + ' · ' + r.schedule[eventIndex(a.eventId)].name,
        money(a.cost),
      ])
    )}</details>`
  );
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
      [
        'Priority retained',
        r.priorityKept + ' / ' + data.events.reduce((n, e) => n + e.priority, 0),
      ],
      ['Locked charges', money(r.committed)],
      ['Upcoming charges', money(r.totalSpend - r.committed)],
      ['Available budget', money(r.budget)],
      ['Balance', money(r.remainingFunds)],
    ])}
    <h3>What was checked</h3>
    <p>Checks cover room size and availability, shifts, shared speakers, audience limits, double bookings, cost totals, locked sessions and change records.</p>
    <p class="hint">“Optimal” means the solver reached the best objective for these inputs and rules. It does not predict a judging score.</p>`
  );
}
let draft, lastSelection;
const presets = [
  [
    'Pulse Fest',
    'Try changing the sponsor cut. The first 14 completed events keep their time, room and crew.',
    'E17',
    'R7',
  ],
  [
    'Workshop rescue',
    'Try 199 seats in Backup hall. Change it to 200 and run again to test the boundary.',
    'W',
    'C',
  ],
  [
    'Sapphire',
    'Four equally sized halls cost less. Compare the first plan with the final tally after the 30% cut.',
  ],
  [
    'Guest series',
    'After running, add a speaker cancellation for Maya. Only the completed talk should remain.',
  ],
  [
    'Flexible day',
    'Thirty events each span two of twelve blocks. Each needs the same crew throughout.',
  ],
];
function editor() {
  modal(
    'Open a case',
    `<div class="modes">${btn('guided', 'Quick test')}${btn('raw', 'JSON or file')}</div>
    <section id="guided">
      <label class="field">Starting case<select id="preset">${options([...presets.map(([name], i) => [i, name]), ...(sample === 'custom' ? [['custom', 'Current case']] : [])], sample)}</select></label>
      <p class="hint" id="tip"></p>
      <div id="tune"></div>
    </section>
    <section id="raw" hidden>
      <p>Paste JSON or open a scenario or exported plan. Only use fictional data.</p>
      <details class="schema"><summary>Input guide and examples</summary>
      <p>Use whole rupees and unique IDs. Supply <code>budget</code>, ordered <code>slots</code>, <code>venues</code> with capacity, <code>volunteers</code> with optional shift slots and <code>events</code> with attendance, minimum staff and preferred slot.</p>
      <p>Optional <code>updates</code> run in order. A speaker ID withdraws all future talks. An event ID cancels just that session. Set <code>afterSlot</code> to lock elapsed work.</p>
      <a href="https://github.com/Raghuvansyn/relay-festival#input-contract" target="_blank" rel="noopener">Full input and output guide ↗</a></details>
      <label class="field">Scenario file<input id="file" type="file" accept="application/json,.json"></label>
      <label class="field">Scenario JSON<textarea id="json" spellcheck="false"></textarea></label>
      <div class="row">${btn('sample', 'Use workshop example', 'soft')}${btn('copydraft', 'Replace with quick test', 'soft')}</div>
    </section>
    <div class="controls runner">${btn('run', 'Run case', 'btn primary')}${btn('input', 'Save input')}<span class="note" id="runHint"></span></div>`
  );
  loadPreset();
  showEditor(false);
}
function showEditor(raw) {
  if (!$('#guided').hidden && raw && !$('#json').dataset.edited) {
    if (!readFields()) return;
    $('#json').value = JSON.stringify(draft, null, 2);
  }
  $('#panel [data-action="copydraft"]').hidden = !$('#json').dataset.edited;
  $('#guided').hidden = raw;
  $('#raw').hidden = !raw;
  updateRunHint();
  for (const [mode, on] of [
    ['guided', !raw],
    ['raw', raw],
  ])
    $('#panel [data-action="' + mode + '"]').setAttribute('aria-pressed', String(on));
  $('.error').textContent = '';
}
function updateRunHint() {
  $('#runHint').textContent = $('#json').dataset.edited
    ? $('#guided').hidden
      ? 'Run case uses this JSON. Quick test has a separate draft.'
      : 'Run case uses these fields. Your JSON draft is separate.'
    : 'Runs in this tab. Export your plan before leaving.';
}
function loadPreset() {
  const k = $('#preset').value;
  draft = structuredClone(k === 'custom' ? data : samples[Number(k)]);
  const [, hint, event, venue] = presets[k] ?? [];
  const focus =
    k === 'custom' && lastSelection?.name === draft.name ? lastSelection : { event, venue };
  $('#tip').textContent =
    hint ?? 'Adjust your current input and replay the full timeline from the start.';
  const pick = (id, title, rows, wanted) =>
    `<label class="field">${title}<select id="${id}">${options(
      rows.map((row, i) => [
        i,
        row.name && row.id !== row.name ? row.name + ' · ' + row.id : row.id,
      ]),
      Math.max(
        0,
        rows.findIndex((row) => row.id === wanted)
      )
    )}</select></label>`;
  const cut = draft.updates?.find((u) => u.type === 'budget_cut' && u.percent != null);
  $('#tune').innerHTML =
    `<div class="pair">${numeric('budget', 'Opening budget (₹)', draft.budget)}${cut ? numeric('percent', 'First cut (%)', cut.percent, 0, 100) : ''}</div>
    ${pick('editEvent', 'Event', draft.events, focus.event)}<div class="pair" id="eventFields"></div>
    ${pick('editRoom', 'Venue', draft.venues, focus.venue)}<div class="pair" id="roomFields"></div>`;
  setEventFields();
  setRoomFields();
  $('.error').textContent = '';
}
function numeric(key, label, value, min = 0, max = 100000000) {
  return `<label class="field">${label}<input type="number" data-key="${key}" value="${value ?? 0}" min="${min}" max="${max}" step="1" required></label>`;
}
function setEventFields() {
  const e = draft.events[$('#editEvent').value];
  $('#eventFields').innerHTML =
    numeric('attendance', 'Guests', e.attendance, 1, 1000000) +
    numeric('staff', 'Minimum crew', e.staff, 0, 500) +
    numeric('cost', 'Event cost (₹)', e.cost);
}
function setRoomFields() {
  const v = draft.venues[$('#editRoom').value];
  $('#roomFields').innerHTML =
    numeric('capacity', 'Seats', v.capacity, 1, 1000000) +
    numeric('cost', 'Cost per block (₹)', v.cost);
}
function readFields() {
  for (const field of $('#tune').querySelectorAll('input'))
    if (!field.reportValidity()) return false;
  return true;
}
function editField(field) {
  const key = field.dataset.key;
  if (!key || !field.validity.valid) return;
  if (key === 'percent') {
    const cut = draft.updates.find((u) => u.type === 'budget_cut' && u.percent != null);
    if (cut.percent !== field.valueAsNumber) cut.label = `Budget falls ${field.valueAsNumber}%`;
    cut.percent = field.valueAsNumber;
    $('#tip').textContent = 'The new cut applies at the same point in the timeline.';
    return;
  }
  const row = field.closest('#eventFields')
    ? draft.events[$('#editEvent').value]
    : field.closest('#roomFields')
      ? draft.venues[$('#editRoom').value]
      : draft;
  row[key] = field.valueAsNumber;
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
        ['cancel_event', 'Cancel one event'],
        ['volunteer_absent', 'Volunteer absent'],
        ['protect_event', 'Protect an event'],
        ['advance', 'Advance time'],
      ],
      'close_venues'
    )}</select></label>
    <p id="protectionNote" class="hint" hidden></p>
    <div id="params"></div><div class="controls">${btn('apply', 'Replan festival', 'btn primary')}${btn('close', 'Cancel')}</div>`
  );
  // Keep each draft in this dialog, even if a time change temporarily removes all choices.
  const choices = new Map();
  $('#when').onchange = $('#kind').onchange = () => fields(choices);
  fields(choices);
}
function eligibleEvent(a, start = data.slots.indexOf(current().afterSlot) + 1) {
  if (data.updates.slice(0, step).some((u) => u.events?.includes(a.eventId))) return false;
  if (a.slot) return data.slots.indexOf(a.slot) >= start;
  const e = data.events.find((e) => e.id === a.eventId);
  return e.allowedSlots.some((slot) => {
    const t = data.slots.indexOf(slot);
    return t >= start && t + e.duration <= data.slots.length;
  });
}
function fields(choices) {
  const kind = $('#kind').value,
    r = current(),
    after = $('#when').value,
    start = data.slots.indexOf(after) + 1,
    params = $('#params'),
    apply = $('#panel [data-action="apply"]');
  $('#panel .error').textContent = '';
  const prior =
    r.protection?.achieved && r.schedule.find((a) => a.eventId === r.protection.eventId);
  const reminder = $('#protectionNote');
  const expires = prior && data.slots.indexOf(prior.slot) >= start;
  reminder.textContent =
    kind === 'protect_event'
      ? (expires ? 'This replaces protection for ' + prior.name + '. ' : '') +
        'The selected event gets first priority for this step only. The next update can change the plan.'
      : expires
        ? 'Protection for ' + prior.name + ' ends with this update. Its place may change.'
        : '';
  reminder.hidden = !reminder.textContent;

  if (kind === 'set_budget') {
    // Leave the input itself in place while editing the time, including a blank or partial number.
    if ($('#param')?.type === 'number') return;
    params.innerHTML = `<label class="field">New total budget in INR<input type="number" id="param" required min="0" max="100000000" value="${esc(choices.get(kind) ?? r.budget)}"></label><p class="note">Use whole rupees, including money already committed.</p>`;
    const budget = $('#param');
    budget.oninput = () => {
      choices.set(kind, budget.value);
      apply.disabled = !budget.validity.valid;
    };
    apply.disabled = !budget.validity.valid;
    return;
  }
  if (kind === 'advance') {
    const cursor = data.slots.indexOf(r.afterSlot) + 1;
    apply.disabled = start <= cursor;
    params.innerHTML = `<p class="note">${
      cursor === data.slots.length
        ? 'The last block is complete. Select an earlier step to replay the day.'
        : apply.disabled
          ? 'Choose a later point in time to advance.'
          : 'Sessions that have started by then will be locked.'
    }</p>`;
    return;
  }

  // A room closure, absence or speaker withdrawal cannot interrupt a running session.
  const running = r.schedule.filter((a) => {
    const t = data.slots.indexOf(a.slot);
    return t >= 0 && t < start && t + a.slots.length > start;
  });
  const updates = data.updates.slice(0, step);
  const available = (key) =>
    data[key].filter(
      (v) =>
        !running.some((a) => (key === 'venues' ? a.venue === v.id : a.staffing.includes(v.id))) &&
        v.slots.some(
          (s) =>
            data.slots.indexOf(s) >= start &&
            !updates.some((u) => u[key]?.includes(v.id) && u.slots.includes(s))
        )
    );
  const candidates = r.schedule.filter((a) => eligibleEvent(a, start));
  let label,
    items,
    empty,
    note = '';
  const multiple = kind === 'close_venues';
  if (multiple) {
    label = 'Rooms to close for the remaining day';
    items = available('venues').map((v) => [v.id, v.name + ' · ' + v.capacity + ' seats']);
    empty = 'No rooms can close at this time. Check for remaining blocks and running sessions.';
    note = 'Select one or more rooms. Use ⌘ or Ctrl for multiple selections on a computer.';
  } else if (kind === 'volunteer_absent') {
    label = 'Unavailable volunteer';
    items = available('volunteers').map((v) => [
      v.id,
      v.name === v.id ? v.id : v.name + ' · ' + v.id,
    ]);
    empty = 'No volunteers have remaining shifts outside ongoing sessions.';
    note = 'Only volunteers with shifts left and no session in progress are listed.';
  } else if (kind === 'speaker_cancel') {
    const speakers = new Map();
    for (const a of candidates)
      if (a.speaker && !running.some((live) => live.speaker === a.speaker))
        speakers.set(a.speaker, (speakers.get(a.speaker) ?? 0) + 1);
    label = 'Speaker';
    items = [...speakers].map(([id, count]) => [id, id + ' · ' + noun(count, 'session')]);
    empty = 'No named speaker can withdraw at this time. Running sessions stay fixed.';
    note =
      'Withdraw all remaining sessions for this speaker. Choose Cancel one event to remove just one session.';
  } else {
    label = 'Event';
    items = candidates.map((a) => [
      a.eventId,
      (a.name === a.eventId ? a.name : a.name + ' (' + a.eventId + ')') +
        (a.slot ? ' · ' + a.slot : ' · currently out'),
    ]);
    empty = 'No remaining events at this point in the day.';
  }

  if (!items.length) {
    params.innerHTML = `<p class="note" role="status">${empty}</p>`;
    apply.disabled = true;
    return;
  }
  if (!choices.has(kind)) choices.set(kind, new Set([items[0][0]]));
  const wanted = choices.get(kind);
  const kept = items.filter(([id]) => wanted.has(id));
  const missing = kept.length < wanted.size;
  const prompt =
    !multiple && !kept.length ? '<option value="" disabled selected>Choose again</option>' : '';
  const warning = missing
    ? `<p class="hint" id="unavailable" role="status">${
        kept.length
          ? 'Some rooms are unavailable at this time. Only the highlighted rooms will close.'
          : 'Your previous choice is unavailable at this time. Select another option or change the time.'
      }</p>`
    : '';
  params.innerHTML = `<label class="field">${label}<select id="param" ${multiple ? 'multiple size="5"' : ''}>${prompt}${items
    .map(
      ([id, name]) =>
        `<option value="${esc(id)}" ${wanted.has(id) ? 'selected' : ''}>${esc(name)}</option>`
    )
    .join('')}</select></label>${warning}${note ? '<p class="note">' + note + '</p>' : ''}`;
  apply.disabled = !kept.length;
  const select = $('#param');
  select.onchange = () => {
    choices.set(kind, new Set([...select.selectedOptions].map((o) => o.value)));
    apply.disabled = !select.value;
    $('#unavailable')?.remove();
  };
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
  if (type === 'speaker_cancel') {
    u.speaker = value;
    u.label = 'Speaker cancelled';
  }
  if (type === 'cancel_event' || type === 'protect_event') {
    u.event = value;
    u.label = type === 'protect_event' ? 'Protected event' : 'Event cancelled';
  }
  branch(u);
}
function guide() {
  modal(
    'How Relay works',
    `<h3>Replay a festival</h3><p>Select a step to compare the plan before and after a disruption. Inspect any event to see its room, cost and crew. The Crew tab shows spare volunteers by shift.</p>
    <h3>Try a change</h3><p>Choose Add incident to close a room, change funding or withdraw a speaker. Select a cancelled event in Events or the change log to give it first choice for one replan. Undo restores your previous plan.</p>
    <h3>Check the result</h3><p>Open the badge next to the festival name to review constraint checks. When budget alone rules out one more session, See the calculation shows the minimum shortfall.</p>
    <h3>Run your own case</h3><p>Choose Open case → Quick test to edit a demo, or JSON or file for your own timetable. Switching to a demo keeps your last custom case in the scenario menu for this tab. Export plan before leaving to keep your work.</p>`
  );
}
function modelView() {
  modal(
    'Model & assumptions',
    `<h3>Decision rules</h3><p>Relay locks started sessions, then maximizes event count and total priority in that order. It weighs savings, schedule changes and room fit to break ties. An operator can give one event first choice for one step. The next replan returns to normal priorities.</p>
    <h3>What gets counted</h3><p>Retained includes finished, running and scheduled events. Completed counts events whose final block has ended. Each event incurs its fixed cost once and a room charge for every block it occupies.</p>
    <h3>Constraints and limits</h3><p>Headcounts stay fixed. Rooms, shifts, speakers, groups, audience limits and budgets must fit. Volunteers have interchangeable skills and stay with a session throughout. Blocks include setup time. A cut below committed costs suspends new spending and flags the shortfall.</p>
    <h3>Test evidence</h3><p>The planner matched exhaustive search on 250 small single-block cases and all 500 steps in 100 mixed-duration cases for event count and priority. These are local tests. Large or time-limited cases use an audited backup when needed, with no guarantee of optimality.</p>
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
    case 'changes':
      $('.rail h2').focus({ preventScroll: true });
      $('.rail').scrollIntoView({ block: 'start' });
      break;
    case 'back':
      $('.tab.on').focus({ preventScroll: true });
      $('.board').scrollIntoView({ block: 'start' });
      break;
    case 'resetFilters':
      $('#query').value = '';
      $('#filter').value = 'all';
      filterList();
      $('#query').focus();
      break;
    case 'event':
      detail(Number(i));
      break;
    case 'guide':
      guide();
      break;
    case 'model':
      modelView();
      break;
    case 'calculation':
      calculationView();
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
    case 'guided':
    case 'raw':
      showEditor(action === 'raw');
      break;
    case 'incident':
      incident();
      break;
    case 'apply':
      applyIncident();
      break;
    case 'protect':
      if (step >= 20 || !eligibleEvent(current().schedule[Number(i)])) return;
      branch({ type: 'protect_event', event: data.events[Number(i)].id, label: 'Protected event' });
      break;
    case 'undo': {
      const prev = history.pop();
      if (!prev) return;
      restore(prev);
      break;
    }
    case 'sample':
      $('#json').value = JSON.stringify(samples[1], null, 2);
      markEdited();
      break;
    case 'copydraft':
      $('#json').value = JSON.stringify(draft, null, 2);
      delete $('#json').dataset.edited;
      updateRunHint();
      $('#panel [data-action="copydraft"]').hidden = true;
      $('#file').value = '';
      $('.error').textContent = '';
      break;
    case 'run':
    case 'input': {
      try {
        if (!$('#guided').hidden && !readFields()) return;
        const str = $('#guided').hidden ? $('#json').value : JSON.stringify(draft);
        if (new Blob([str]).size > 5242880) throw new Error('Use a file under 5 MiB.');
        const obj = JSON.parse(str),
          raw = obj?.input ?? obj;
        if (new Blob([JSON.stringify(raw)]).size > 524288)
          throw new Error('Use a scenario under 512 KiB.');
        if (action === 'input') download(raw, 'relay-input.json');
        else {
          const selection = $('#guided').hidden
            ? null
            : {
                name: draft.name,
                event: draft.events[$('#editEvent').value].id,
                venue: draft.venues[$('#editRoom').value].id,
              };
          compute(raw, 'custom', false, {
            selection,
            selectedStep: obj?.input ? obj.selectedStep : undefined,
          });
        }
      } catch (err) {
        message(err.message);
      }
      break;
    }
  }
});
document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'preset') loadPreset();
  if (t.id === 'editEvent') setEventFields();
  if (t.id === 'editRoom') setRoomFields();
  if (t.id === 'scenario') chooseScenario(t.value);
  if (t.id === 'filter') filterList();
  if (t.id === 'file' && t.files[0]) {
    try {
      if (t.files[0].size > 5242880) throw new Error('File exceeds 5 MiB.');
      const obj = JSON.parse(await t.files[0].text());
      if (!t.isConnected) return;
      const payload = obj?.input ? { input: obj.input, selectedStep: obj.selectedStep } : obj;
      $('#json').value = JSON.stringify(payload, null, 2);
      markEdited();
      $('.error').textContent = '';
    } catch (err) {
      message(err.message);
    }
  }
});
function markEdited() {
  $('#json').dataset.edited = '1';
  updateRunHint();
  $('#panel [data-action="copydraft"]').hidden = false;
  $('.error').textContent = '';
}
document.addEventListener('input', (e) => {
  if (e.target.id === 'json') markEdited();
  if (e.target.dataset.key) editField(e.target);
  if (e.target.id === 'query') filterList();
});
compute(samples[0], '0');
