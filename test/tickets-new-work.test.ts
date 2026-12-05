import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { NewWork } from '../src/tickets.ts';
import type { FakeTaiga, FakeUserStory } from './support/fake-taiga.ts';
import { startHarness, writes } from './support/harness.ts';

// Thursday 2026-11-19, 10:00 in UTC+7: the plan starts today.
const ENV = { TZ: 'Asia/Ho_Chi_Minh', TAIGENT_NOW: '2026-11-19T03:00:00.000Z' };
const RANGE = ['--from', '2026-11-16', '--to', '2026-11-22'];

const id = (story: FakeUserStory) => ({ ref: story.ref, project: 'alpha' });

/** A full week: 8h due Thursday (in progress), 8h due Friday, 4h due Monday. */
function seed(fake: FakeTaiga) {
  const alpha = fake.addProject({ slug: 'alpha', name: 'Alpha' });
  const story = (subject: string, fields: Partial<FakeUserStory>) =>
    Object.assign(fake.addUserStory({ project: alpha.id, subject }), { assigned_users: [fake.user.id], ...fields });
  return {
    thursday: story('thursday', { status_name: 'In progress', due_date: '2026-11-19', total_points: 8 }),
    friday: story('friday', { status_name: 'Ready', due_date: '2026-11-20', total_points: 8 }),
    monday: story('monday', { status_name: 'Ready', due_date: '2026-11-23', total_points: 4 }),
  };
}

test('tickets --new suggests the earliest due date that moves no ticket, and re-plans the tickets a chosen due date pushes late', async (t) => {
  const h = await startHarness(t);
  const { thursday, friday, monday } = seed(h.fake);

  const result = await h.taigent(['tickets', ...RANGE, '--new', 'IMG-BLUR=5', '--new', 'IMG-VIEWER=3@2026-11-20', '--json'], { env: ENV });

  assert.equal(result.code, 0, result.stderr);
  const report = result.json<{ replan: unknown[]; newWork: NewWork }>();
  assert.deepEqual(report.replan, [], 'without the new work nothing is at risk');
  const { items, plan, replan } = report.newWork;
  // IMG-BLUR: due Thursday, Friday or Monday it would push that day's ticket late; due Tuesday it fits after them.
  assert.deepEqual(items[0], {
    key: 'IMG-BLUR',
    hours: 5,
    dueDate: null,
    suggestedDueDate: '2026-11-24',
    plannedFinishDay: '2026-11-24',
    atRisk: false,
    sameDueDate: [],
    sharingTickets: [id(friday), id(monday)],
  });
  // IMG-VIEWER fits on Monday; due Friday it goes ahead of Friday's ticket, which then finishes Monday.
  assert.deepEqual(items[1], {
    key: 'IMG-VIEWER',
    hours: 3,
    dueDate: '2026-11-20',
    suggestedDueDate: '2026-11-23',
    plannedFinishDay: '2026-11-20',
    atRisk: false,
    sameDueDate: [id(friday)],
    sharingTickets: [id(friday)],
  });
  assert.deepEqual(plan.days, [
    { date: '2026-11-19', hours: 8, entries: [{ ...id(thursday), hours: 8 }] },
    { date: '2026-11-20', hours: 8, entries: [{ key: 'IMG-VIEWER', hours: 3 }, { ...id(friday), hours: 5 }] },
    { date: '2026-11-23', hours: 8, entries: [{ ...id(friday), hours: 3 }, { ...id(monday), hours: 4 }, { key: 'IMG-BLUR', hours: 1 }] },
    { date: '2026-11-24', hours: 4, entries: [{ key: 'IMG-BLUR', hours: 4 }] },
  ]);
  assert.deepEqual(replan, [
    {
      ...id(friday),
      id: friday.id,
      subject: 'friday',
      dueDate: '2026-11-20',
      proposedDueDate: '2026-11-23',
      sharingTickets: [id(monday)],
      comment:
        'Dời hạn từ 20/11/2026 sang 23/11/2026: còn 8h việc, xếp 8h mỗi ngày làm việc theo thứ tự hạn thì xong ngày 23/11/2026.' +
        ` Trùng ngày với #${monday.ref}, IMG-VIEWER (sắp tạo), IMG-BLUR (sắp tạo).`,
    },
  ]);
  assert.deepEqual(writes(h.fake), []);

  const text = await h.taigent(['tickets', ...RANGE, '--new', 'IMG-VIEWER=3@2026-11-20'], { env: ENV });
  assert.equal(text.code, 0, text.stderr);
  assert.match(text.stdout, new RegExp(`IMG-VIEWER 3h: due 2026-11-20 \\(suggested 2026-11-23\\), planned finish 2026-11-20, same due date as alpha#${friday.ref}`));
  assert.match(text.stdout, new RegExp(`alpha#${friday.ref} due 2026-11-20 -> 2026-11-23: Dời hạn`));
});

test('tickets --new with a malformed value, or on another command, is a usage error before Taiga is contacted (exit 2)', async (t) => {
  const h = await startHarness(t);
  for (const args of [
    ['tickets', ...RANGE, '--new', 'IMG-BLUR'],
    ['tickets', ...RANGE, '--new', 'img-blur=5'],
    ['tickets', ...RANGE, '--new', 'IMG-BLUR=0'],
    ['tickets', ...RANGE, '--new', 'IMG-BLUR=5@2026-02-30'],
    ['tickets', ...RANGE, '--new', 'IMG-BLUR=5', '--new', 'IMG-BLUR=2'],
    ['plan', '--project', 'alpha', '--new', 'IMG-BLUR=5'],
  ]) {
    const result = await h.taigent(args, { env: ENV });
    assert.equal(result.code, 2, `${args.join(' ')}\n${result.stderr}`);
    assert.match(result.stderr, /--new/);
  }
  assert.deepEqual(h.fake.requests, []);
});
