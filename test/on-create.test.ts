import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Plan } from '../src/planner.ts';
import { OFFLINE, startHarness, writes, type Harness } from './support/harness.ts';

interface ErrorOutput {
  error: { kind: string; issues?: { file: string; path: string; rule: string; message: string }[] };
}

const BACKLOG = (me: string) => `epics:
  - key: IMG
    subject: Case images
    stories:
      - key: IMG-VIEWER
        subject: Zoom into a case image to check details
        use_case: { as_a: doctor, i_want_to: zoom into an image, so_that: I check the treated area }
        scenarios: [{ scenario: Zoom, given: [an image is open], when: I scroll up, then: the image zooms up to 100% }]
        on_create:
          status: ready
          assignee: [${me}, Lan]
          points: { Back: 5, front: 3 }
          due_date: 2026-12-08
          custom_attributes: { Spent Time: 2 }
        tasks:
          - key: IMG-VIEWER-UI
            subject: Viewer component
            on_create:
              status: In progress
              assignee: lan
              due_date: 2026-12-04
              custom_attributes: { Estimate: 6 }
`;

async function project(h: Harness) {
  const demo = h.fake.addProject({ slug: 'demo' });
  const lan = h.fake.addUser({ username: 'Lan' });
  h.fake.addMembership({ project: demo.id, role: 'back', user: lan.id });
  const spent = h.fake.addCustomAttribute({ itemType: 'userstory', project: demo.id, name: 'Spent Time', type: 'number' });
  const estimate = h.fake.addCustomAttribute({ itemType: 'task', project: demo.id, name: 'Estimate', type: 'number' });
  return { demo, lan, spent, estimate };
}

const attributeValues = (h: Harness, itemType: string, item: number) =>
  h.fake.state.customAttributeValues.find((values) => values.itemType === itemType && values.item === item)?.attributes_values;

test('apply creates stories and tasks with their on_create status, assignees, points and attribute values', async (t) => {
  const h = await startHarness(t);
  const { demo, lan, spent, estimate } = await project(h);
  const me = h.fake.user;
  await h.writeManifest('demo', 'backlog.yaml', BACKLOG(me.username));

  const plan = await h.taigent(['plan', '--project', 'demo']);
  assert.equal(plan.code, 3, plan.stderr);
  assert.match(plan.stdout, new RegExp(`create story IMG-VIEWER .*\\[on create: status Ready; assignees ${me.username}, Lan; points Back 5, Front 3; due 2026-12-08; Spent Time: 2\\]`));
  assert.match(plan.stdout, /create task IMG-VIEWER-UI .*\[on create: status In progress; assignee Lan; due 2026-12-04; Estimate: 6\]/);

  const result = await h.taigent(['apply', '--project', 'demo', '--yes']);

  assert.equal(result.code, 0, result.stderr);
  const [story] = h.fake.state.userStories;
  const [task] = h.fake.state.tasks;
  const role = (name: string) => String(h.fake.state.roles.find((r) => r.project === demo.id && r.name === name)!.id);
  const point = (value: number) => h.fake.state.points.find((p) => p.project === demo.id && p.value === value)!.id;
  assert.equal(story!.status_name, 'Ready');
  assert.equal(story!.assigned_to, me.id);
  assert.deepEqual(story!.assigned_users, [me.id, lan.id]);
  assert.deepEqual(story!.points, { [role('Back')]: point(5), [role('Front')]: point(3) });
  assert.equal(story!.total_points, 8);
  assert.equal(story!.due_date, '2026-12-08');
  assert.deepEqual(attributeValues(h, 'userstory', story!.id), { [String(spent.id)]: 2 });
  assert.equal(task!.status_name, 'In progress');
  assert.equal(task!.assigned_to, lan.id);
  assert.equal(task!.due_date, '2026-12-04');
  assert.deepEqual(attributeValues(h, 'task', task!.id), { [String(estimate.id)]: 6 });
});

test('on_create is never compared again: people change those values on Taiga and plan stays clean', async (t) => {
  const h = await startHarness(t);
  const { spent } = await project(h);
  await h.writeManifest('demo', 'backlog.yaml', BACKLOG(h.fake.user.username));
  const applied = await h.taigent(['apply', '--project', 'demo', '--yes']);
  assert.equal(applied.code, 0, applied.stderr);

  // The team moves on: other status, no assignee, more time spent; the manifest's on_create names a status and a
  // member the project does not have, which only matters for items still to create.
  const [story] = h.fake.state.userStories;
  Object.assign(story!, { status_name: 'Done', is_closed: true, assigned_to: null, assigned_users: [] });
  h.fake.state.customAttributeValues.find((v) => v.itemType === 'userstory' && v.item === story!.id)!.attributes_values = { [String(spent.id)]: 7 };
  await h.writeManifest('demo', 'backlog.yaml', BACKLOG(h.fake.user.username).replace('status: ready', 'status: Shipped').replace('assignee: lan', 'assignee: nobody'));

  const plan = await h.taigent(['plan', '--project', 'demo', '--json']);

  assert.equal(plan.code, 0, plan.stderr);
  assert.equal(plan.json<Plan>().changes, false);
  assert.deepEqual(plan.json<Plan>().blocked, []);
});

test('an on_create name the project does not define fails plan and apply with on-create-value, before any write', async (t) => {
  const h = await startHarness(t);
  await project(h);
  const backlog = BACKLOG(h.fake.user.username)
    .replace('status: ready', 'status: Shipped')
    .replace('points: { Back: 5, front: 3 }', 'points: { Product Owner: 5, Back: 4 }')
    .replace('assignee: lan', 'assignee: nobody')
    .replace('Estimate: 6', 'Hours: 6');
  await h.writeManifest('demo', 'backlog.yaml', backlog);

  for (const args of [['plan'], ['apply', '--yes']]) {
    const result = await h.taigent([...args, '--project', 'demo', '--json']);

    assert.equal(result.code, 4, result.stderr);
    const { error } = result.json<ErrorOutput>();
    assert.equal(error.kind, 'validation');
    assert.deepEqual(
      error.issues?.map((i) => [i.path, i.rule]),
      [
        ['epics[0].stories[0].on_create.status', 'on-create-value'],
        ['epics[0].stories[0].on_create.points.Product Owner', 'on-create-value'],
        ['epics[0].stories[0].on_create.points.Back', 'on-create-value'],
        ['epics[0].stories[0].tasks[0].on_create.assignee', 'on-create-value'],
        ['epics[0].stories[0].tasks[0].on_create.custom_attributes.Hours', 'on-create-value'],
      ],
    );
    const messages = error.issues!.map((i) => i.message);
    assert.match(messages[0]!, /"Shipped".*"New", "Ready", "In progress", "Ready for test", "Done", "Archived"/);
    assert.match(messages[1]!, /"Product Owner".*"UX", "Design", "Front", "Back"/);
    assert.match(messages[2]!, /4 is not a points value.*"1\/2"/);
    assert.match(messages[3]!, /"nobody" is not a member/);
  }
  assert.deepEqual(writes(h.fake), []);
});

test('validate checks the shape of on_create offline', async (t) => {
  const h = await startHarness(t);
  await h.writeManifest(
    'demo',
    'backlog.yaml',
    `epics:
  - key: IMG
    subject: Case images
    stories:
      - key: IMG-VIEWER
        subject: Zoom into a case image
        use_case: { as_a: doctor, i_want_to: zoom, so_that: I check details }
        scenarios: [{ scenario: Zoom, given: [an image is open], when: I scroll up, then: it zooms }]
        custom_attributes: { Spent Time: 1 }
        on_create:
          status: ''
          due_date: 08/12/2026
          assignee: [an, An]
          points: { Back: big }
          custom_attributes: { Spent Time: 2 }
          sprint: Sprint 1
        tasks:
          - key: IMG-VIEWER-UI
            subject: Viewer component
            on_create:
              assignee: [an, binh]
              points: { Back: 1 }
`,
  );

  const result = await h.taigent(['validate', '--project', 'demo', '--json'], { env: OFFLINE });

  assert.equal(result.code, 4, result.stderr);
  assert.deepEqual(
    result.json<ErrorOutput>().error.issues?.map((i) => [i.path, i.rule]),
    [
      ['epics[0].stories[0].on_create.sprint', 'known-field'],
      ['epics[0].stories[0].on_create.status', 'required'],
      ['epics[0].stories[0].on_create.due_date', 'type'],
      ['epics[0].stories[0].on_create.assignee', 'on-create'],
      ['epics[0].stories[0].on_create.points.Back', 'type'],
      ['epics[0].stories[0].on_create.custom_attributes.Spent Time', 'on-create'],
      ['epics[0].stories[0].tasks[0].on_create.points', 'known-field'],
      ['epics[0].stories[0].tasks[0].on_create.assignee', 'type'],
    ],
  );
});
