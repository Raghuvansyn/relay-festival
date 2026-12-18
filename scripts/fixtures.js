'use strict';
const fs = require('node:fs');
const save = (name, x) =>
  fs.writeFileSync('examples/' + name + '.json', JSON.stringify(x, null, 2) + '\n');
const slots = ['09:00', '10:30', '12:00', '13:30', '15:00', '16:30'];
const venues = [
  ['Arena', 1400, 5400],
  ['Amphitheatre', 850, 3600],
  ['Forum', 600, 2900],
  ['Gallery', 400, 2400],
  ['Studio', 320, 1850],
  ['Commons', 260, 1500],
  ['North Hall', 220, 1150],
  ['Lab A', 150, 900],
  ['Lab B', 120, 750],
  ['Terrace', 90, 550],
].map(([name, capacity, cost], i) => ({ id: 'R' + (i + 1), name, capacity, cost }));
const volunteers = Array.from({ length: 50 }, (_, i) => ({
  id: 'V' + String(i + 1).padStart(2, '0'),
  slots:
    i < 12
      ? slots.slice(0, 3)
      : i < 24
        ? slots.slice(3)
        : i < 36
          ? slots.filter((_, t) => t !== i % 6)
          : slots,
}));
const rows = [
  ['Opening set', 1, 1180, 12600, 5],
  ['Printmaking', 7, 175, 7300, 2],
  ['Street theatre', 4, 370, 9100, 3],
  ['Beat lab', 9, 94, 5900, 2],
  ['Campus quiz', 3, 520, 11000, 4],
  ['Design keynote', 2, 770, 16000, 4],
  ['Clay studio', 8, 128, 8400, 2],
  ['Robotics', 5, 292, 12200, 4],
  ['Poetry circle', 10, 80, 6200, 2],
  ['Film screening', 4, 330, 9700, 3],
  ['Dance heats', 1, 1100, 14200, 5],
  ['Photo walk', 9, 108, 6900, 2],
  ['Sound design', 7, 200, 9200, 3],
  ['Startup pitch', 3, 530, 13600, 4],
  ['Sketch jam', 6, 236, 9500, 3],
  ['Indie showcase', 2, 740, 17200, 5],
  ['Music workshop', 5, 200, 12400, 4],
  ['Folk tales', 8, 135, 7200, 3],
  ['Debate final', 4, 375, 13000, 4],
  ['Lens lab', 10, 77, 6400, 2],
  ['Band battle', 1, 1020, 18600, 5],
  ['Maker fair', 3, 480, 15200, 4],
  ['Improv', 5, 278, 11500, 3],
  ['Zine exchange', 9, 93, 6400, 1],
  ['Fireside chat', 6, 225, 11300, 3],
  ['Closing concert', 1, 1380, 19000, 5],
  ['Awards', 3, 550, 14100, 5],
  ['Open mic', 5, 270, 11500, 3],
  ['Chess final', 8, 126, 8000, 2],
  ['Light show', 2, 760, 17100, 4],
];
const events = rows.map(([name, r, attendance, cost, priority], i) => {
  const start = Math.floor(i / 5),
    slot = slots[start];
  return {
    id: 'E' + String(i + 1).padStart(2, '0'),
    name,
    slot,
    venue: 'R' + r,
    attendance,
    cost,
    priority,
    staff: Math.ceil(attendance / 160) + 1,
    allowedSlots: slots.slice(start, priority === 5 ? start + 1 : start + 3),
    ...(i === 5 ? { speaker: 'Guest A' } : {}),
  };
});
save('festival', {
  name: 'Pulse Fest',
  attendees: 5000,
  budget: 500000,
  slots,
  venues,
  volunteers,
  events,
  updates: [
    { type: 'speaker_cancel', speaker: 'Guest A', afterSlot: '09:00', label: 'Keynote withdrawn' },
    { type: 'close_venues', venues: ['R5', 'R6'], afterSlot: '10:30', label: 'Two rooms closed' },
    { type: 'budget_cut', percent: 30, afterSlot: '12:00', label: 'Sponsor withdraws' },
  ],
});
save('workshop', {
  name: 'Workshop rescue',
  budget: 500000,
  attendees: 5000,
  slots: ['11:00', '14:00'],
  venues: [
    { id: 'A', name: 'Original hall', capacity: 250, cost: 15000 },
    { id: 'B', name: 'Small lab', capacity: 120, cost: 1000 },
    { id: 'C', name: 'Backup hall', capacity: 220, cost: 20000 },
  ],
  volunteers: [{ id: 'V1' }, { id: 'V2' }],
  events: [
    {
      id: 'W',
      name: 'Music workshop',
      attendance: 200,
      staff: 2,
      slot: '11:00',
      venue: 'A',
      priority: 5,
      cost: 300000,
    },
  ],
  updates: [
    { type: 'budget_cut', label: 'Budget falls 30%', percent: 30 },
    { type: 'close_venue', venue: 'A', label: 'Hall A closes' },
  ],
});
