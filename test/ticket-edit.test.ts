import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FakeTaiga } from './support/fake-taiga.ts';
import { startHarness } from './support/harness.ts';

interface StatusJson {
  ticket: { type: 'story' | 'task'; id: number; ref: number; subject: string; project: { slug: string } };
  from: string;
  to: string;
  isClosed: boolean;
  changed: boolean;
  spentTime: { from: number | null; to: number; changed: boolean } | null;
  reason: string | null;
}

// Thursday 2026-11-19, 10:00 in UTC+7: a ticket due 2026-11-18 is overdue, one due 2026-11-19 is not.
const NOW_ENV = { TZ: 'Asia/Ho_Chi_Minh', TAIGENT_NOW: '2026-11-19T03:00:00.000Z' };

/**
 * A project with one planned ticket of the fake user (`In progress`), one story of someone else, one task of the fake
 * user (`New`) in someone else's story and one task of someone else.
 */
function seed(fake: FakeTaiga) {
  const me = fake.user.id;
  const other = fake.addUser({ username: 'other' }).id;
  const alpha = fake.addProject({ slug: 'alpha', name: 'Alpha', members: [me, other] });
  const mine = Object.assign(fake.addUserStory({ project: alpha.id, subject: 'Login form' }), { assigned_users: [me], status_name: 'In progress' });
  const theirs = Object.assign(fake.addUserStory({ project: alpha.id, subject: 'Their story' }), { assigned_users: [other] });
  const myTask = Object.assign(fake.addTask({ project: alpha.id, user_story: theirs.id, subject: 'Build the API' }), { assigned_to: me });
  const theirTask = Object.assign(fake.addTask({ project: alpha.id, user_story: theirs.id, subject: 'Their task' }), { assigned_to: other });
  return { alpha, mine, theirs, myTask, theirTask };
}

const patches = (fake: FakeTaiga) => fake.requests.filter((request) => request.method === 'PATCH');

test('status moves your ticket to the named status at once (any case, words unquoted) and closes it on Done', async (t) => {
  const h = await startHarness(t);
  const { mine } = seed(h.fake);

  const ready = await h.taigent(['status', '--project', 'alpha', String(mine.ref), 'ready', 'for', 'TEST']);
  assert.equal(ready.code, 0, ready.stderr);
  assert.equal(ready.stdout, `#${mine.ref} Login form (alpha): In progress → Ready for test\n`);
  assert.equal(mine.is_closed, false);

  const done = await h.taigent(['status', '--project', 'alpha', `#${mine.ref}`, 'Done', '--tested', '--json']);
  assert.equal(done.code, 0, done.stderr);
  assert.deepEqual(done.json<StatusJson>(), {
    ticket: { type: 'story', id: mine.id, ref: mine.ref, subject: 'Login form', project: { id: mine.project, slug: 'alpha', name: 'Alpha' } },
    from: 'Ready for test',
    to: 'Done',
    isClosed: true,
    changed: true,
    spentTime: null,
    reason: null,
  });
  assert.equal(mine.is_closed, true);
  assert.equal(mine.status_name, 'Done');
  assert.ok(mine.finish_date !== null, 'closing records the closing time');
});

test('status writes nothing when the ticket already has that status', async (t) => {
  const h = await startHarness(t);
  const { mine } = seed(h.fake);

  const result = await h.taigent(['status', '--project', 'alpha', String(mine.ref), 'In', 'progress', '--json']);

  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.json<StatusJson>().changed, false);
  assert.deepEqual(patches(h.fake), []);
});

test("status and comment refuse a story or task that is not yours, an unknown ref or an unknown status (exit 2, nothing written)", async (t) => {
  const h = await startHarness(t);
  const { mine, theirs, theirTask } = seed(h.fake);

  const notMine = await h.taigent(['status', '--project', 'alpha', String(theirs.ref), 'Done']);
  const notMyTask = await h.taigent(['comment', '--project', 'alpha', String(theirTask.ref), 'done']);
  const unknownRef = await h.taigent(['comment', '--project', 'alpha', '999', 'done']);
  const unknownStatus = await h.taigent(['status', '--project', 'alpha', String(mine.ref), 'Finished']);

  assert.equal(notMine.code, 2);
  assert.match(notMine.stderr, new RegExp(`#${theirs.ref} is not a ticket or task of taigent-bot in alpha \\(no user story or task #${theirs.ref} assigned to them\\)`));
  assert.equal(notMyTask.code, 2);
  assert.match(notMyTask.stderr, new RegExp(`#${theirTask.ref} is not a ticket or task of taigent-bot in alpha`));
  assert.equal(unknownRef.code, 2);
  assert.match(unknownRef.stderr, /#999 is not a ticket or task of taigent-bot in alpha/);
  assert.equal(unknownStatus.code, 2);
  assert.match(unknownStatus.stderr, /unknown user story status "Finished" in alpha; use one of: New, Ready, In progress, Ready for test, Done, Archived/);
  assert.deepEqual(patches(h.fake), []);
  assert.deepEqual(h.fake.state.comments, []);
  assert.equal(theirs.is_closed, false);
});

test('status reports a conflict naming the ticket when someone changed its status meanwhile (exit 5)', async (t) => {
  const h = await startHarness(t);
  const { alpha, mine } = seed(h.fake);
  const ready = h.fake.state.storyStatuses.find((s) => s.project === alpha.id && s.name === 'Ready')!;
  h.fake.onRequest({ method: 'GET', path: '/userstory-statuses', run: () => h.fake.editItem(mine, { status: ready.id, status_name: 'Ready' }) });

  const result = await h.taigent(['status', '--project', 'alpha', String(mine.ref), 'Done', '--tested', '--json']);

  assert.equal(result.code, 5);
  assert.equal(result.json<{ error: { kind: string; key: string } }>().error.kind, 'conflict');
  assert.equal(result.json<{ error: { kind: string; key: string } }>().error.key, `#${mine.ref}`);
  assert.equal(mine.status_name, 'Ready');
});

test('status refuses to move a ticket to Done without --tested (exit 2, nothing written)', async (t) => {
  const h = await startHarness(t);
  const { mine } = seed(h.fake);

  const result = await h.taigent(['status', '--project', 'alpha', String(mine.ref), 'Done']);

  assert.equal(result.code, 2);
  assert.match(result.stderr, new RegExp(`moving #${mine.ref} to Done needs --tested: confirm that it was tested and passed`));
  assert.deepEqual(patches(h.fake), []);
  assert.equal(mine.status_name, 'In progress');
});

test('status into Ready for test or Done needs the Spent Time: on Taiga already, or written first from --spent', async (t) => {
  const h = await startHarness(t);
  const { alpha, mine } = seed(h.fake);
  const spent = h.fake.addCustomAttribute({ itemType: 'userstory', project: alpha.id, name: 'Spent Time', type: 'number' });
  const notes = h.fake.addCustomAttribute({ itemType: 'userstory', project: alpha.id, name: 'Notes' });
  h.fake.editAttributeValues('userstory', mine.id, { [notes.id]: 'keep me' });
  const values = () => h.fake.state.customAttributeValues.find((v) => v.itemType === 'userstory' && v.item === mine.id)!.attributes_values;

  const refused = await h.taigent(['status', '--project', 'alpha', String(mine.ref), 'Ready', 'for', 'test']);
  assert.equal(refused.code, 2);
  assert.match(refused.stderr, new RegExp(`#${mine.ref} has no Spent Time: moving it to Ready for test needs the hours you spent, e.g. taigent status --project alpha ${mine.ref} --spent 3 Ready for test`));
  assert.deepEqual(patches(h.fake), []);

  const moved = await h.taigent(['status', '--project', 'alpha', String(mine.ref), '--spent', '2.5', 'Ready', 'for', 'test']);
  assert.equal(moved.code, 0, moved.stderr);
  assert.equal(moved.stdout, `#${mine.ref} Login form (alpha): In progress → Ready for test, Spent Time none → 2.5h\n`);
  assert.deepEqual(values(), { [notes.id]: 'keep me', [spent.id]: 2.5 }, 'the other values are kept');
  assert.equal(mine.status_name, 'Ready for test');

  // Its Spent Time is on Taiga now: Done needs only --tested.
  const done = await h.taigent(['status', '--project', 'alpha', String(mine.ref), 'Done', '--tested', '--json']);
  assert.equal(done.code, 0, done.stderr);
  assert.equal(done.json<StatusJson>().spentTime, null);
  assert.equal(mine.status_name, 'Done');

  const same = await h.taigent(['status', '--project', 'alpha', String(mine.ref), 'Done', '--spent', '2.5']);
  assert.equal(same.code, 0, same.stderr);
  assert.equal(same.stdout, `#${mine.ref} Login form (alpha) is already Done, Spent Time already 2.5h\n`);
});

test('status --spent where the project has no Spent Time attribute is refused (exit 2, nothing written)', async (t) => {
  const h = await startHarness(t);
  const { mine } = seed(h.fake);

  const result = await h.taigent(['status', '--project', 'alpha', String(mine.ref), '--spent', '3', 'Ready', 'for', 'test']);

  assert.equal(result.code, 2);
  assert.match(result.stderr, /alpha has no user story attribute "Spent Time": --spent has nowhere to go/);
  assert.deepEqual(patches(h.fake), []);
});

test('status into Ready for test or Done of a ticket whose due date has passed needs --reason, saved with the move in one PATCH', async (t) => {
  const h = await startHarness(t);
  const { mine } = seed(h.fake);
  mine.due_date = '2026-11-18';

  const refused = await h.taigent(['status', '--project', 'alpha', String(mine.ref), 'Ready', 'for', 'test'], { env: NOW_ENV });
  assert.equal(refused.code, 2);
  assert.match(refused.stderr, new RegExp(`#${mine.ref} was due 2026-11-18: moving it to Ready for test needs the reason it is late, e.g. taigent status --project alpha ${mine.ref} --reason '<why>' Ready for test`));
  assert.deepEqual(patches(h.fake), []);

  // Not a finishing move: no reason needed, even overdue.
  const ready = await h.taigent(['status', '--project', 'alpha', String(mine.ref), 'Ready'], { env: NOW_ENV });
  assert.equal(ready.code, 0, ready.stderr);

  const moved = await h.taigent(['status', '--project', 'alpha', String(mine.ref), '--reason', ' Chờ API bên đối tác tới 18/11 ', 'Ready', 'for', 'test', '--json'], { env: NOW_ENV });
  assert.equal(moved.code, 0, moved.stderr);
  assert.equal(moved.json<StatusJson>().reason, 'Chờ API bên đối tác tới 18/11');
  assert.equal(mine.status_name, 'Ready for test');
  assert.equal(patches(h.fake).length, 2, 'the status and its reason go in one PATCH');
  assert.deepEqual(h.fake.state.comments, [{ itemType: 'userstory', item: mine.id, user: h.fake.user.id, comment: 'Chờ API bên đối tác tới 18/11' }]);

  // Ready for test → Done of an overdue ticket needs one too.
  const done = await h.taigent(['status', '--project', 'alpha', String(mine.ref), 'Done', '--tested'], { env: NOW_ENV });
  assert.equal(done.code, 2);
  assert.match(done.stderr, /was due 2026-11-18: moving it to Done needs the reason it is late/);
  const doneWithReason = await h.taigent(['status', '--project', 'alpha', String(mine.ref), 'Done', '--tested', '--reason', 'QA test xong muộn'], { env: NOW_ENV });
  assert.equal(doneWithReason.code, 0, doneWithReason.stderr);
  assert.equal(doneWithReason.stdout, `#${mine.ref} Login form (alpha): Ready for test → Done, with the reason\n`);
});

test('status into Ready for test on the due date needs no reason, and --reason with no move writes nothing', async (t) => {
  const h = await startHarness(t);
  const { mine } = seed(h.fake);
  mine.due_date = '2026-11-19';

  const moved = await h.taigent(['status', '--project', 'alpha', String(mine.ref), 'Ready', 'for', 'test', '--json'], { env: NOW_ENV });
  assert.equal(moved.code, 0, moved.stderr);
  assert.equal(moved.json<StatusJson>().reason, null);

  const same = await h.taigent(['status', '--project', 'alpha', String(mine.ref), '--reason', 'late', 'Ready', 'for', 'test', '--json'], { env: NOW_ENV });
  assert.equal(same.code, 0, same.stderr);
  assert.equal(same.json<StatusJson>().changed, false);
  assert.equal(same.json<StatusJson>().reason, null);
  assert.equal(patches(h.fake).length, 1);
  assert.deepEqual(h.fake.state.comments, []);
});

test('comment adds the words after the ref as one comment to your ticket', async (t) => {
  const h = await startHarness(t);
  const { mine } = seed(h.fake);

  const result = await h.taigent(['comment', '--project', 'alpha', String(mine.ref), 'Đã', 'test', 'xong', 'trên', 'UAT']);

  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, `Commented on #${mine.ref} Login form (alpha)\n`);
  assert.deepEqual(h.fake.state.comments, [{ itemType: 'userstory', item: mine.id, user: h.fake.user.id, comment: 'Đã test xong trên UAT' }]);
  assert.equal(mine.status_name, 'In progress');
});

test('comment takes a text after -- as is, even one that starts with a dash or spans lines', async (t) => {
  const h = await startHarness(t);
  const { mine } = seed(h.fake);
  const text = '--yes là tôi đã test\n- bước 2 xong';

  const result = await h.taigent(['comment', '--project', 'alpha', '--json', String(mine.ref), '--', text]);

  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(result.json<{ ticket: { ref: number }; comment: string }>(), {
    ticket: { type: 'story', id: mine.id, ref: mine.ref, subject: 'Login form', project: { id: mine.project, slug: 'alpha', name: 'Alpha' } },
    comment: text,
  });
  assert.deepEqual(h.fake.state.comments, [{ itemType: 'userstory', item: mine.id, user: h.fake.user.id, comment: text }]);
});

test('status and comment need --project, a ref and what to write (exit 2 before Taiga is contacted)', async (t) => {
  const h = await startHarness(t);

  for (const args of [
    ['status', '84', 'Done'],
    ['status', '--project', 'alpha'],
    ['status', '--project', 'alpha', 'abc', 'Done'],
    ['status', '--project', 'alpha', '84'],
    ['comment', '--project', 'alpha', '84'],
    ['status', '--project', 'alpha', '84', '--spent', '0', 'Ready', 'for', 'test'],
    ['status', '--project', 'alpha', '84', '--spent', '3h', 'Ready', 'for', 'test'],
    ['comment', '--project', 'alpha', '84', '--spent', '3', 'done'],
    ['comment', '--project', 'alpha', '84', '--tested', 'done'],
    ['comment', '--project', 'alpha', '84', '--reason', 'late', 'done'],
    ['status', '--project', 'alpha', '84', '--reason', '  ', 'Ready', 'for', 'test'],
  ]) {
    const result = await h.taigent(args);
    assert.equal(result.code, 2, args.join(' '));
  }
  assert.deepEqual(h.fake.requests, []);
});

test('status moves your task with the task statuses, in one PATCH of the task', async (t) => {
  const h = await startHarness(t);
  const { myTask } = seed(h.fake);

  const moved = await h.taigent(['status', '--project', 'alpha', String(myTask.ref), 'in', 'PROGRESS', '--json']);

  assert.equal(moved.code, 0, moved.stderr);
  assert.deepEqual(moved.json<StatusJson>(), {
    ticket: { type: 'task', id: myTask.id, ref: myTask.ref, subject: 'Build the API', project: { id: myTask.project, slug: 'alpha', name: 'Alpha' } },
    from: 'New',
    to: 'In progress',
    isClosed: false,
    changed: true,
    spentTime: null,
    reason: null,
  });
  assert.deepEqual(patches(h.fake).map((request) => request.path), [`/tasks/${myTask.id}`]);
  assert.equal(myTask.status_name, 'In progress');

  const unknown = await h.taigent(['status', '--project', 'alpha', String(myTask.ref), 'Done']);
  assert.equal(unknown.code, 2);
  assert.match(unknown.stderr, /unknown task status "Done" in alpha; use one of: New, In progress, Ready for test, Closed, Needs Info/);
});

test('status into Ready for test or Closed of your task needs its Spent Time, Closed also --tested', async (t) => {
  const h = await startHarness(t);
  const { alpha, myTask } = seed(h.fake);
  const spent = h.fake.addCustomAttribute({ itemType: 'task', project: alpha.id, name: 'Spent Time', type: 'number' });
  const values = () => h.fake.state.customAttributeValues.find((v) => v.itemType === 'task' && v.item === myTask.id)!.attributes_values;

  const refused = await h.taigent(['status', '--project', 'alpha', String(myTask.ref), 'Ready', 'for', 'test']);
  assert.equal(refused.code, 2);
  assert.match(refused.stderr, new RegExp(`#${myTask.ref} has no Spent Time: moving it to Ready for test needs the hours you spent`));
  assert.deepEqual(patches(h.fake), []);

  const ready = await h.taigent(['status', '--project', 'alpha', String(myTask.ref), '--spent', '1.5', 'Ready', 'for', 'test']);
  assert.equal(ready.code, 0, ready.stderr);
  assert.equal(ready.stdout, `#${myTask.ref} Build the API (alpha): New → Ready for test, Spent Time none → 1.5h\n`);
  assert.deepEqual(values(), { [spent.id]: 1.5 });
  assert.equal(myTask.status_name, 'Ready for test');

  const untested = await h.taigent(['status', '--project', 'alpha', String(myTask.ref), 'Closed']);
  assert.equal(untested.code, 2);
  assert.match(untested.stderr, new RegExp(`moving #${myTask.ref} to Closed needs --tested: confirm that it was tested and passed`));

  const closed = await h.taigent(['status', '--project', 'alpha', String(myTask.ref), 'Closed', '--tested', '--json']);
  assert.equal(closed.code, 0, closed.stderr);
  assert.equal(closed.json<StatusJson>().isClosed, true);
  assert.equal(myTask.is_closed, true);
  assert.ok(myTask.finished_date !== null, 'closing records the closing time');
});

test('status of your task whose due date has passed needs --reason into Ready for test; --spent without a task Spent Time is refused', async (t) => {
  const h = await startHarness(t);
  const { alpha, myTask } = seed(h.fake);
  // A story Spent Time only: tasks of this project need no hours, and --spent on a task has nowhere to go.
  h.fake.addCustomAttribute({ itemType: 'userstory', project: alpha.id, name: 'Spent Time', type: 'number' });
  myTask.due_date = '2026-11-18';

  const noAttribute = await h.taigent(['status', '--project', 'alpha', String(myTask.ref), '--spent', '2', 'In', 'progress'], { env: NOW_ENV });
  assert.equal(noAttribute.code, 2);
  assert.match(noAttribute.stderr, /alpha has no task attribute "Spent Time": --spent has nowhere to go/);

  const refused = await h.taigent(['status', '--project', 'alpha', String(myTask.ref), 'Ready', 'for', 'test'], { env: NOW_ENV });
  assert.equal(refused.code, 2);
  assert.match(refused.stderr, new RegExp(`#${myTask.ref} was due 2026-11-18: moving it to Ready for test needs the reason it is late`));
  assert.deepEqual(patches(h.fake), []);

  const moved = await h.taigent(['status', '--project', 'alpha', String(myTask.ref), '--reason', 'API docs came late', 'Ready', 'for', 'test', '--json'], { env: NOW_ENV });
  assert.equal(moved.code, 0, moved.stderr);
  assert.equal(moved.json<StatusJson>().reason, 'API docs came late');
  assert.equal(patches(h.fake).length, 1, 'the status and its reason go in one PATCH');
  assert.deepEqual(h.fake.state.comments, [{ itemType: 'task', item: myTask.id, user: h.fake.user.id, comment: 'API docs came late' }]);
});

test('comment adds a comment to your task', async (t) => {
  const h = await startHarness(t);
  const { myTask } = seed(h.fake);

  const result = await h.taigent(['comment', '--project', 'alpha', String(myTask.ref), 'API', 'merged', '--json']);

  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(result.json<{ ticket: { type: string; ref: number }; comment: string }>(), {
    ticket: { type: 'task', id: myTask.id, ref: myTask.ref, subject: 'Build the API', project: { id: myTask.project, slug: 'alpha', name: 'Alpha' } },
    comment: 'API merged',
  });
  assert.deepEqual(patches(h.fake).map((request) => request.path), [`/tasks/${myTask.id}`]);
  assert.deepEqual(h.fake.state.comments, [{ itemType: 'task', item: myTask.id, user: h.fake.user.id, comment: 'API merged' }]);
});

test('status reports a conflict naming your task when someone changed it meanwhile (exit 5)', async (t) => {
  const h = await startHarness(t);
  const { alpha, myTask } = seed(h.fake);
  const needsInfo = h.fake.state.taskStatuses.find((s) => s.project === alpha.id && s.name === 'Needs Info')!;
  h.fake.onRequest({ method: 'GET', path: '/task-statuses', run: () => h.fake.editItem(myTask, { status: needsInfo.id, status_name: 'Needs Info' }) });

  const result = await h.taigent(['status', '--project', 'alpha', String(myTask.ref), 'In', 'progress', '--json']);

  assert.equal(result.code, 5);
  assert.equal(result.json<{ error: { kind: string; key: string } }>().error.key, `#${myTask.ref}`);
  assert.equal(myTask.status_name, 'Needs Info');
});

interface DueJson {
  ticket: { type: 'story'; id: number; ref: number; subject: string; project: { id: number; slug: string; name: string } };
  from: string | null;
  to: string;
  changed: boolean;
  comment: string | null;
}

test('due sets the due date of your ticket and adds the words after the day as a comment, in one PATCH', async (t) => {
  const h = await startHarness(t);
  const { mine } = seed(h.fake);
  mine.due_date = '2026-11-20';

  const result = await h.taigent(['due', '--project', 'alpha', `#${mine.ref}`, '2026-11-24', 'Dời', 'hạn:', 'chung', 'ngày', 'với', '#7', '--json']);

  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(result.json<DueJson>(), {
    ticket: { type: 'story', id: mine.id, ref: mine.ref, subject: 'Login form', project: { id: mine.project, slug: 'alpha', name: 'Alpha' } },
    from: '2026-11-20',
    to: '2026-11-24',
    changed: true,
    comment: 'Dời hạn: chung ngày với #7',
  });
  assert.equal(patches(h.fake).length, 1);
  assert.equal(mine.due_date, '2026-11-24');
  assert.deepEqual(h.fake.state.comments, [{ itemType: 'userstory', item: mine.id, user: h.fake.user.id, comment: 'Dời hạn: chung ngày với #7' }]);
  assert.equal(mine.status_name, 'In progress');
});

test('due without a comment prints the change, and sets a first due date on a ticket that had none', async (t) => {
  const h = await startHarness(t);
  const { mine } = seed(h.fake);

  const result = await h.taigent(['due', '--project', 'alpha', String(mine.ref), '2026-11-24']);

  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, `#${mine.ref} Login form (alpha): due date none → 2026-11-24\n`);
  assert.equal(mine.due_date, '2026-11-24');
  assert.deepEqual(h.fake.state.comments, []);
});

test('due writes nothing when the ticket already has that due date, except the comment when one is given', async (t) => {
  const h = await startHarness(t);
  const { mine } = seed(h.fake);
  mine.due_date = '2026-11-24';

  const same = await h.taigent(['due', '--project', 'alpha', String(mine.ref), '2026-11-24', '--json']);
  assert.equal(same.code, 0, same.stderr);
  const json = same.json<DueJson>();
  assert.deepEqual([json.from, json.to, json.changed, json.comment], ['2026-11-24', '2026-11-24', false, null]);
  const text = await h.taigent(['due', '--project', 'alpha', String(mine.ref), '2026-11-24']);
  assert.equal(text.stdout, `#${mine.ref} Login form (alpha) is already due 2026-11-24: nothing changed\n`);
  assert.deepEqual(patches(h.fake), []);

  const commented = await h.taigent(['due', '--project', 'alpha', String(mine.ref), '2026-11-24', 'vẫn', 'kịp', '--json']);
  assert.equal(commented.code, 0, commented.stderr);
  assert.equal(commented.json<DueJson>().changed, false);
  assert.equal(commented.json<DueJson>().comment, 'vẫn kịp');
  assert.equal(patches(h.fake).length, 1);
  assert.equal('due_date' in (patches(h.fake)[0]!.body as object), false, 'the due date is not sent again');
  assert.deepEqual(h.fake.state.comments, [{ itemType: 'userstory', item: mine.id, user: h.fake.user.id, comment: 'vẫn kịp' }]);
});

test('due refuses a story that is not yours, an unknown ref or an invalid day (exit 2, nothing written)', async (t) => {
  const h = await startHarness(t);
  const { mine, theirs } = seed(h.fake);

  const notMine = await h.taigent(['due', '--project', 'alpha', String(theirs.ref), '2026-11-24']);
  const unknownRef = await h.taigent(['due', '--project', 'alpha', '999', '2026-11-24', '--json']);
  assert.equal(notMine.code, 2);
  assert.match(notMine.stderr, new RegExp(`#${theirs.ref} is not a ticket of taigent-bot in alpha`));
  assert.equal(unknownRef.code, 2);
  assert.equal(unknownRef.json<{ error: { kind: string } }>().error.kind, 'usage');
  assert.match(unknownRef.stderr, /#999 is not a ticket of taigent-bot in alpha/);
  assert.equal(theirs.due_date, null);

  const before = h.fake.requests.length;
  for (const day of ['2026-02-30', '24-11-2026', 'tomorrow']) {
    const invalid = await h.taigent(['due', '--project', 'alpha', String(mine.ref), day]);
    assert.equal(invalid.code, 2, day);
    assert.match(invalid.stderr, new RegExp(`due needs the new due date as YYYY-MM-DD after the ref, got "${day}"`));
  }
  for (const args of [['due', '84', '2026-11-24'], ['due', '--project', 'alpha'], ['due', '--project', 'alpha', 'abc', '2026-11-24'], ['due', '--project', 'alpha', '84']]) {
    assert.equal((await h.taigent(args)).code, 2, args.join(' '));
  }
  assert.equal(h.fake.requests.length, before, 'invalid input never reaches Taiga');
  assert.deepEqual(patches(h.fake), []);
  assert.equal(mine.due_date, null);
});

test('due reports a conflict naming the ticket when someone changed it meanwhile (exit 5)', async (t) => {
  const h = await startHarness(t);
  const { mine } = seed(h.fake);
  h.fake.onRequest({ method: 'PATCH', path: `/userstories/${mine.id}`, run: () => h.fake.editItem(mine, { due_date: '2026-11-30' }) });

  const result = await h.taigent(['due', '--project', 'alpha', String(mine.ref), '2026-11-24', '--json']);

  assert.equal(result.code, 5);
  assert.equal(result.json<{ error: { kind: string; key: string } }>().error.kind, 'conflict');
  assert.equal(result.json<{ error: { kind: string; key: string } }>().error.key, `#${mine.ref}`);
  assert.equal(mine.due_date, '2026-11-30');
});
