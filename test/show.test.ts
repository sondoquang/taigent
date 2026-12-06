import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TicketContext } from '../src/show.ts';
import type { FakeTaiga } from './support/fake-taiga.ts';
import { startHarness, writes } from './support/harness.ts';

/** The web front of the fake: its API URL without `/api/v1`. */
const frontOf = (fake: FakeTaiga) => fake.url.replace(/\/api\/v1$/, '');

/**
 * A project with an epic, a sprint and a story of two assignees in both, blocked, estimated, tagged `src:auth-login`,
 * with two tasks (one of someone else), custom attribute values, an attachment and comments.
 */
function seed(fake: FakeTaiga) {
  const me = fake.user.id;
  const alice = fake.addUser({ username: 'alice' });
  const alpha = fake.addProject({ slug: 'alpha', name: 'Alpha', members: [me, alice.id] });
  const epic = fake.addEpic({ project: alpha.id, subject: 'Auth epic' });
  const sprint = fake.addMilestone({ project: alpha.id, name: 'Sprint 3', estimated_start: '2026-12-01', estimated_finish: '2026-12-14' });
  const description = '## Use case\nAs a user I log in.\n\n- [ ] Scenario: wrong password';
  const story = Object.assign(fake.addUserStory({ project: alpha.id, subject: 'Login form', description, tags: ['src:auth-login', 'type:feature'] }), {
    assigned_users: [me, alice.id],
    assigned_to: me,
    due_date: '2026-12-10',
    milestone: sprint.id,
    total_points: 5,
    status_name: 'In progress',
    is_blocked: true,
    blocked_note: 'Waiting for the API',
  });
  fake.addEpicRelatedUserStory(epic.id, story.id);
  const build = Object.assign(fake.addTask({ project: alpha.id, user_story: story.id, subject: 'Build form', description: 'Use the form kit.\nNo new CSS.' }), {
    assigned_to: alice.id,
    status_name: 'In progress',
  });
  const tests = fake.addTask({ project: alpha.id, user_story: story.id, subject: 'Write tests' });
  const spent = fake.addCustomAttribute({ itemType: 'userstory', project: alpha.id, name: 'Spent Time', type: 'number' });
  const notes = fake.addCustomAttribute({ itemType: 'userstory', project: alpha.id, name: 'Notes' });
  fake.addCustomAttribute({ itemType: 'userstory', project: alpha.id, name: 'Estimate', type: 'number' });
  fake.editAttributeValues('userstory', story.id, { [spent.id]: 3, [notes.id]: '' });
  fake.addAttachment({ project: alpha.id, objectType: 'userstories', object_id: story.id, name: 'mockup.png', content: 'png-bytes', description: 'Login mockup' });
  fake.addHistory(story, { at: '2026-12-02T09:00:00.000Z', comment: 'API ready on staging', user: alice.id });
  fake.addHistory(story, { at: '2026-12-01T09:00:00.000Z', comment: 'Start with the form' });
  fake.addStatusChange(story, { at: '2026-12-01T10:00:00.000Z', from: 'New', to: 'In progress' });
  return { alpha, alice, epic, sprint, story, build, tests, description };
}

test('show prints the full context of a story of anyone: assignees, sprint, epics, tasks, attributes, attachments, comments (read-only)', async (t) => {
  const h = await startHarness(t);
  const { alpha, epic, sprint, story, build, tests, description } = seed(h.fake);
  const attachment = h.fake.state.attachments[0]!;

  const result = await h.taigent(['show', '--project', 'alpha', `#${story.ref}`, '--json']);

  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(result.json<TicketContext>(), {
    project: { id: alpha.id, slug: 'alpha', name: 'Alpha' },
    type: 'story',
    id: story.id,
    ref: story.ref,
    subject: 'Login form',
    url: `${frontOf(h.fake)}/project/alpha/us/${story.ref}`,
    status: { name: 'In progress', isClosed: false },
    isBlocked: true,
    blockedNote: 'Waiting for the API',
    assignees: ['taigent-bot', 'alice'],
    dueDate: '2026-12-10',
    sprint: { id: sprint.id, name: 'Sprint 3', start: '2026-12-01', finish: '2026-12-14' },
    tags: ['src:auth-login', 'type:feature'],
    key: 'AUTH-LOGIN',
    description,
    customAttributes: { 'Spent Time': 3 },
    points: 5,
    epics: [{ ref: epic.ref, subject: 'Auth epic' }],
    story: null,
    tasks: [
      { ref: build.ref, subject: 'Build form', status: 'In progress', isClosed: false, assignee: 'alice', description: 'Use the form kit.\nNo new CSS.' },
      { ref: tests.ref, subject: 'Write tests', status: 'New', isClosed: false, assignee: null, description: '' },
    ],
    issue: null,
    attachments: [{ name: 'mockup.png', url: `http://fake/media/attachments/${attachment.id}/mockup.png`, size: 9, description: 'Login mockup' }],
    comments: [
      { at: '2026-12-01T09:00:00.000Z', author: 'taigent-bot', text: 'Start with the form' },
      { at: '2026-12-02T09:00:00.000Z', author: 'alice', text: 'API ready on staging' },
    ],
  });
  assert.deepEqual(writes(h.fake), []);
});

test('show without --json prints a readable block: header, facts, the description verbatim, then the lists', async (t) => {
  const h = await startHarness(t);
  const { epic, story, build, tests, description } = seed(h.fake);

  const result = await h.taigent(['show', '--project', 'alpha', String(story.ref)]);

  assert.equal(result.code, 0, result.stderr);
  const lines = result.stdout.split('\n');
  assert.equal(lines[0], `#${story.ref} Login form (user story, In progress)`);
  for (const line of [
    `URL: ${frontOf(h.fake)}/project/alpha/us/${story.ref}`,
    'Key: AUTH-LOGIN',
    'Assignees: taigent-bot, alice',
    'Due: 2026-12-10',
    'Sprint: Sprint 3 (2026-12-01 – 2026-12-14)',
    'Blocked: Waiting for the API',
    'Points: 5',
    `Epics: #${epic.ref} Auth epic`,
    `  #${build.ref} Build form (In progress, alice)`,
    '    Use the form kit.',
    `  #${tests.ref} Write tests (New, unassigned)`,
    '  Spent Time: 3',
    '  2026-12-02T09:00:00.000Z alice:',
    '    API ready on staging',
  ]) {
    assert.ok(lines.includes(line), `missing line: ${line}\n${result.stdout}`);
  }
  assert.ok(result.stdout.includes(`\nDescription:\n${description}\n\nTasks:\n`), result.stdout);
  assert.match(result.stdout, /\n {2}mockup\.png \(9 bytes\): http:\/\/fake\/media\/attachments\/\d+\/mockup\.png – Login mockup\n/);
});

test('show of a task names its story; of an issue, its type, severity and priority', async (t) => {
  const h = await startHarness(t);
  const { alpha, alice, story, build } = seed(h.fake);
  build.due_date = '2026-12-05';
  const named = (list: { project: number; name: string; id: number }[], name: string) => list.find((value) => value.project === alpha.id && value.name === name)!.id;
  const issue = h.fake.addIssue({
    project: alpha.id,
    subject: 'Crash on submit',
    description: 'Steps: submit twice.',
    type: named(h.fake.state.issueTypes, 'Question'),
    severity: named(h.fake.state.severities, 'Critical'),
    priority: named(h.fake.state.priorities, 'High'),
  });
  issue.assigned_to = alice.id;
  h.fake.addAttachment({ project: alpha.id, objectType: 'issues', object_id: issue.id, name: 'trace.txt', content: 'stack' });

  const task = await h.taigent(['show', '--project', 'alpha', String(build.ref), '--json']);
  assert.equal(task.code, 0, task.stderr);
  const shownTask = task.json<TicketContext>();
  assert.equal(shownTask.type, 'task');
  assert.equal(shownTask.url, `${frontOf(h.fake)}/project/alpha/task/${build.ref}`);
  assert.deepEqual(shownTask.story, { ref: story.ref, subject: 'Login form', status: 'In progress' });
  assert.deepEqual(shownTask.assignees, ['alice']);
  assert.equal(shownTask.dueDate, '2026-12-05');
  assert.equal(shownTask.description, 'Use the form kit.\nNo new CSS.');
  assert.deepEqual([shownTask.tasks, shownTask.epics, shownTask.points, shownTask.issue, shownTask.key], [[], [], null, null, null]);

  const taskText = await h.taigent(['show', '--project', 'alpha', String(build.ref)]);
  assert.equal(taskText.code, 0, taskText.stderr);
  assert.ok(taskText.stdout.startsWith(`#${build.ref} Build form (task, In progress)\n`), taskText.stdout);
  assert.ok(taskText.stdout.includes(`\nStory: #${story.ref} Login form (In progress)\n`), taskText.stdout);

  const shown = await h.taigent(['show', '--project', 'alpha', String(issue.ref), '--json']);
  assert.equal(shown.code, 0, shown.stderr);
  const shownIssue = shown.json<TicketContext>();
  assert.equal(shownIssue.type, 'issue');
  assert.equal(shownIssue.url, `${frontOf(h.fake)}/project/alpha/issue/${issue.ref}`);
  assert.deepEqual(shownIssue.issue, { type: 'Question', severity: 'Critical', priority: 'High' });
  assert.deepEqual(shownIssue.status, { name: 'New', isClosed: false });
  assert.deepEqual(shownIssue.assignees, ['alice']);
  assert.equal(shownIssue.description, 'Steps: submit twice.');
  assert.deepEqual(shownIssue.attachments.map((attachment) => attachment.name), ['trace.txt']);
  assert.equal(shownIssue.story, null);

  const issueText = await h.taigent(['show', '--project', 'alpha', String(issue.ref)]);
  assert.ok(issueText.stdout.includes('\nIssue: type Question, severity Critical, priority High\n'), issueText.stdout);
  assert.deepEqual(writes(h.fake), []);
});

test('show refuses an epic ref and a ref no item has (exit 2), and needs --project and one ref before Taiga is contacted', async (t) => {
  const h = await startHarness(t);
  const { epic } = seed(h.fake);

  const isEpic = await h.taigent(['show', '--project', 'alpha', String(epic.ref), '--json']);
  assert.equal(isEpic.code, 2);
  assert.match(isEpic.stderr, new RegExp(`#${epic.ref} of alpha is an epic: show takes the ref of a user story, task or issue`));
  assert.equal(isEpic.json<{ error: { kind: string } }>().error.kind, 'usage');

  const unknown = await h.taigent(['show', '--project', 'alpha', '999']);
  assert.equal(unknown.code, 2);
  assert.match(unknown.stderr, /no user story, task or issue #999 in alpha: show takes the ref of a user story, task or issue/);

  const requests = h.fake.requests.length;
  for (const args of [['show', '84'], ['show', '--project', 'alpha'], ['show', '--project', 'alpha', 'abc'], ['show', '--project', 'alpha', '1', '2']]) {
    const result = await h.taigent(args);
    assert.equal(result.code, 2, args.join(' '));
  }
  assert.equal(h.fake.requests.length, requests);
});
