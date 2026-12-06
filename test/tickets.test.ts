import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FakeTaiga, FakeUserStory } from './support/fake-taiga.ts';
import { startHarness } from './support/harness.ts';

// UTC+7 without daylight saving: the days 2026-11-16..2026-11-22 run from 2026-11-15T17:00Z to 2026-11-22T17:00Z.
const TZ = 'Asia/Ho_Chi_Minh';
const RANGE = ['--from', '2026-11-16', '--to', '2026-11-22'];
// Thursday 2026-11-19, 10:00 local time.
const NOW = '2026-11-19T03:00:00.000Z';
const ENV = { TZ, TAIGENT_NOW: NOW };

interface TicketJson {
  id: number;
  ref: number;
  subject: string;
  status: string;
  progress: string;
  isFinished: boolean;
  project: { id: number; slug: string; name: string };
  sprint: number | null;
  assignees: (string | number)[];
  dueDate: string | null;
  closedAt: string | null;
  finishedAt: string | null;
  dueStatus: string | null;
  lateReason: string | null;
  effort: number | null;
  effortSource: 'spent' | 'points' | 'estimate' | null;
  points: number | null;
  spentTime: number | null;
  spentSource: 'story' | 'tasks' | null;
  estimate: number | null;
  estimateSource: 'points' | 'estimate' | 'tasks' | null;
  remainingWork: number | null;
  latestStartDay: string | null;
  plannedFinishDay: string | null;
  atRisk: boolean;
  sharingTickets: TicketIdJson[];
}

interface TicketIdJson {
  ref: number;
  project: string;
}

/** How the report names a story: its ref and its project's slug. */
const id = (story: FakeUserStory, project = 'alpha'): TicketIdJson => ({ ref: story.ref, project });

interface TicketsJson {
  user: { id: number; username: string };
  project: string | null;
  projectName: string | null;
  range: { from: string; to: string; start: string; end: string };
  sprint: string | null;
  selectedSprints: { project: { id: number; slug: string; name: string }; id: number; name: string; start: string; finish: string; closed: boolean }[];
  today: string;
  generatedAt: string;
  tickets: TicketJson[];
  outsidePeriod: TicketJson[];
  days: { date: string; finished: number; effort: number }[];
  summary: {
    tickets: number;
    byProgress: Record<string, number>;
    finished: { total: number; byDueStatus: Record<string, number>; withoutFinishingDay: number };
    notFinished: { total: number; byDueStatus: Record<string, number> };
    effort: { hours: number; spent: { hours: number; tickets: number }; points: { hours: number; tickets: number }; estimate: { hours: number; tickets: number } };
    projects: { slug: string; name: string; tickets: number; method: 'scrum' | 'kanban' }[];
  };
  plan: { start: string; days: { date: string; hours: number; entries: (TicketIdJson & { hours: number })[] }[] };
  sprints: SprintJson[];
  warnings: Record<'overdue' | 'noDueDate' | 'noEstimate' | 'lateStart' | 'atRisk' | 'lateWithoutReason' | 'dueOutsideSprint', TicketIdJson[]>;
  replan: (TicketIdJson & { id: number; subject: string; dueDate: string; proposedDueDate: string; sharingTickets: TicketIdJson[]; comment: string })[];
  notes: {
    bulkCloses: { count: number; first: string; last: string; tickets: TicketIdJson[] }[];
    missingEffort: TicketIdJson[];
  };
}

/** Every ticket the report holds: the Period's tickets, then those outside the period that the plan and warnings name. */
const listed = (report: TicketsJson): TicketJson[] => [...report.tickets, ...report.outsidePeriod];

interface SprintTaskJson {
  id: number;
  ref: number;
  subject: string;
  status: string;
  isClosed: boolean;
  assignee: string | number | null;
  yours: boolean;
  closedAt: string | null;
  closedInPeriod: boolean;
  spentTime: number | null;
  estimate: number | null;
}

interface SprintJson {
  project: { id: number; slug: string; name: string };
  id: number;
  name: string;
  start: string;
  finish: string;
  closed: boolean;
  totals: { stories: number; storiesClosed: number; tasks: number; tasksClosed: number };
  yourTasks: { total: number; closed: number; closedInPeriod: number; spentTime: number | null; estimate: number | null; spentInPeriod: number | null };
  stories: { id: number; ref: number; subject: string; status: string; isClosed: boolean; assignees: (string | number)[]; yours: boolean; people: (string | number)[]; tasks: SprintTaskJson[] }[];
  tasksWithoutStory: SprintTaskJson[];
}

type StoryFields = Partial<Pick<FakeUserStory, 'is_closed' | 'finish_date' | 'due_date' | 'status_name' | 'total_points'>> & { assigned?: number[] };

/** A story of `project` assigned to the fake user (or `assigned`); a `finish_date` closes it (in Done unless `status_name` says otherwise). */
function addStory(fake: FakeTaiga, project: number, subject: string, { assigned = [fake.user.id], ...fields }: StoryFields): FakeUserStory {
  return Object.assign(fake.addUserStory({ project, subject }), { assigned_users: assigned, is_closed: fields.finish_date != null, ...fields });
}

/**
 * Stories of the fake user (and of someone else) in two projects, in every status, plus a task that is not a ticket:
 * the Period's tickets of 2026-11-16..22 (due in it, or carried over from before it and not finished), the planned
 * tickets and the tickets finished without a due date outside it, and stories that are neither.
 */
function seed(fake: FakeTaiga) {
  const me = fake.user.id;
  const other = fake.addUser({ username: 'other' }).id;
  const stranger = fake.addUser({ username: 'stranger' }).id;
  const alpha = fake.addProject({ slug: 'alpha', name: 'Alpha', members: [me, other] });
  const beta = fake.addProject({ slug: 'beta', name: 'Beta', members: [me, other] });
  const story = (project: number, subject: string, fields: StoryFields) => addStory(fake, project, subject, fields);
  const tickets = {
    carriedReady: story(alpha.id, 'carried over', { status_name: 'Ready', due_date: '2026-11-10', total_points: 1 }),
    readyOverdue: story(alpha.id, 'overdue', { status_name: 'Ready', due_date: '2026-11-18', total_points: 2 }),
    readyOnTrack: story(beta.id, 'on track', { status_name: 'Ready', due_date: '2026-11-20', total_points: 5 }),
    inProgressDueToday: story(beta.id, 'due today', { status_name: 'In progress', due_date: '2026-11-19', total_points: 3, assigned: [other, me, stranger] }),
    readyForTestOnTime: story(alpha.id, 'waiting for QA', { status_name: 'Ready for test', due_date: '2026-11-18', total_points: 1 }),
    doneBeforePeriod: story(alpha.id, 'done the day before, due in the period', { finish_date: '2026-11-15T16:59:59Z', due_date: '2026-11-18' }),
    doneFirstMinute: story(alpha.id, 'first minute', { finish_date: '2026-11-15T17:00:00Z', due_date: '2026-11-16' }),
    doneLate: story(beta.id, 'done late', { finish_date: '2026-11-18T10:00:00Z', due_date: '2026-11-17', total_points: 8 }),
  };
  fake.addStatusChange(tickets.readyForTestOnTime, { at: '2026-11-18T05:00:00Z', from: 'In progress', to: 'Ready for test' });
  const outside = {
    readyDueLater: story(alpha.id, 'due after the period', { status_name: 'Ready', due_date: '2026-12-31' }),
    inProgressNoDueDate: story(alpha.id, 'no due date', { status_name: 'In progress' }),
    doneNoDueDate: story(alpha.id, 'done, no due date', { finish_date: '2026-11-19T01:00:00Z' }),
  };
  // Neither a ticket of the week nor named by its plan or warnings.
  const notInWeek = {
    inNew: story(alpha.id, 'not planned yet', { due_date: '2026-11-19' }),
    archived: story(alpha.id, 'abandoned', { status_name: 'Archived', finish_date: '2026-11-17T03:00:00Z', due_date: '2026-11-18' }),
    doneBeforeDueBefore: story(alpha.id, 'due and done before the period', { finish_date: '2026-11-14T03:00:00Z', due_date: '2026-11-12' }),
    doneDayAfter: story(beta.id, 'done the day after', { finish_date: '2026-11-22T17:00:00Z' }),
    doneWithoutClosingDay: story(beta.id, 'done, no closing day', { is_closed: true, due_date: '2026-11-12' }),
    // Due before the period, finished in it: a ticket of the week it was due, not carried over.
    doneLateInWeek: story(beta.id, 'due before, done in the period', { finish_date: '2026-11-17T03:00:00Z', due_date: '2026-11-12', total_points: 4 }),
    someoneElses: story(alpha.id, 'not mine', { status_name: 'In progress', assigned: [other], due_date: '2026-11-19' }),
  };
  Object.assign(fake.addTask({ project: beta.id, subject: 'task' }), { assigned_to: me, is_closed: false });
  return { me, stranger, alpha, beta, tickets, outside, notInWeek };
}

test("tickets lists the Period's tickets: those due in the period and those carried over into it, by progress group with their due status, without writing", async (t) => {
  const h = await startHarness(t);
  const { me, stranger, beta, tickets, outside } = seed(h.fake);

  const result = await h.taigent(['tickets', ...RANGE, '--json'], { env: ENV });

  assert.equal(result.code, 0, result.stderr);
  const report = result.json<TicketsJson>();
  assert.deepEqual(report.user, { id: me, username: 'taigent-bot' });
  assert.equal(report.project, null);
  assert.equal(report.projectName, null);
  assert.deepEqual(report.sprints, []);
  assert.deepEqual(report.range, { from: '2026-11-16', to: '2026-11-22', start: '2026-11-15T17:00:00.000Z', end: '2026-11-22T17:00:00.000Z' });
  assert.equal(report.today, '2026-11-19');
  assert.equal(report.generatedAt, NOW);
  assert.deepEqual(
    report.tickets.map(({ id, project, progress, isFinished, dueDate, finishedAt, dueStatus }) => ({ id, project: project.slug, progress, isFinished, dueDate, finishedAt, dueStatus })),
    [
      { id: tickets.carriedReady.id, project: 'alpha', progress: 'Ready', isFinished: false, dueDate: '2026-11-10', finishedAt: null, dueStatus: 'Overdue' },
      { id: tickets.readyOverdue.id, project: 'alpha', progress: 'Ready', isFinished: false, dueDate: '2026-11-18', finishedAt: null, dueStatus: 'Overdue' },
      { id: tickets.readyOnTrack.id, project: 'beta', progress: 'Ready', isFinished: false, dueDate: '2026-11-20', finishedAt: null, dueStatus: 'On track' },
      { id: tickets.inProgressDueToday.id, project: 'beta', progress: 'In progress', isFinished: false, dueDate: '2026-11-19', finishedAt: null, dueStatus: 'Due today' },
      { id: tickets.readyForTestOnTime.id, project: 'alpha', progress: 'Ready for test', isFinished: true, dueDate: '2026-11-18', finishedAt: '2026-11-18T05:00:00Z', dueStatus: 'On time' },
      { id: tickets.doneBeforePeriod.id, project: 'alpha', progress: 'Done', isFinished: true, dueDate: '2026-11-18', finishedAt: '2026-11-15T16:59:59Z', dueStatus: 'On time' },
      { id: tickets.doneFirstMinute.id, project: 'alpha', progress: 'Done', isFinished: true, dueDate: '2026-11-16', finishedAt: '2026-11-15T17:00:00Z', dueStatus: 'On time' },
      { id: tickets.doneLate.id, project: 'beta', progress: 'Done', isFinished: true, dueDate: '2026-11-17', finishedAt: '2026-11-18T10:00:00Z', dueStatus: 'Late' },
    ],
  );
  assert.deepEqual(
    report.outsidePeriod.map(({ id }) => id),
    [outside.readyDueLater.id, outside.inProgressNoDueDate.id, outside.doneNoDueDate.id],
    'the planned tickets outside the period, and one finished in it without a due date',
  );
  assert.deepEqual(report.warnings.noDueDate, [id(outside.inProgressNoDueDate), id(outside.doneNoDueDate)]);
  assert.deepEqual(report.warnings.overdue, [id(tickets.carriedReady), id(tickets.readyOverdue)]);
  assert.deepEqual(report.tickets.find((ticket) => ticket.id === tickets.inProgressDueToday.id), {
    id: tickets.inProgressDueToday.id,
    ref: tickets.inProgressDueToday.ref,
    subject: 'due today',
    status: 'In progress',
    progress: 'In progress',
    isFinished: false,
    project: { id: beta.id, slug: 'beta', name: 'Beta' },
    sprint: null,
    assignees: ['other', 'taigent-bot', stranger],
    dueDate: '2026-11-19',
    closedAt: null,
    finishedAt: null,
    dueStatus: 'Due today',
    lateReason: null,
    effort: 3,
    effortSource: 'points',
    points: 3,
    spentTime: null,
    spentSource: null,
    estimate: 3,
    estimateSource: 'points',
    remainingWork: 3,
    latestStartDay: '2026-11-19',
    plannedFinishDay: '2026-11-19',
    atRisk: false,
    sharingTickets: [id(tickets.carriedReady), id(tickets.readyOverdue), id(tickets.readyOnTrack, 'beta')],
  });
  assert.equal(report.tickets.find((ticket) => ticket.id === tickets.doneLate.id)!.closedAt, '2026-11-18T10:00:00Z');
  assert.deepEqual(
    h.fake.requests.filter((r) => r.method !== 'GET' && r.path !== '/auth'),
    [],
    'tickets only reads',
  );
});

test('tickets takes the finishing day from the story history: the last move into Ready for test or Done from a status not finished', async (t) => {
  const h = await startHarness(t);
  const alpha = h.fake.addProject({ slug: 'alpha', name: 'Alpha', members: [h.fake.user.id] });
  const story = (subject: string, fields: StoryFields) => addStory(h.fake, alpha.id, subject, fields);
  const returned = story('returned by QA, finished again', { status_name: 'Ready for test', due_date: '2026-11-18' });
  h.fake.addStatusChange(returned, { at: '2026-11-17T03:00:00Z', from: 'In progress', to: 'Ready for test' });
  h.fake.addStatusChange(returned, { at: '2026-11-18T03:00:00Z', from: 'Ready for test', to: 'In progress' });
  h.fake.addStatusChange(returned, { at: '2026-11-19T02:00:00Z', from: 'In progress', to: 'Ready for test' });
  const doneAfterTest = story('tested, then done', { finish_date: '2026-11-19T02:30:00Z', due_date: '2026-11-18' });
  h.fake.addStatusChange(doneAfterTest, { at: '2026-11-17T09:00:00Z', from: 'In progress', to: 'Ready for test' });
  h.fake.addStatusChange(doneAfterTest, { at: '2026-11-19T02:30:00Z', from: 'Ready for test', to: 'Done' });
  const doneWithoutHistory = story('done, no history', { finish_date: '2026-11-17T10:00:00Z', due_date: '2026-11-17' });
  const readyForTestWithoutHistory = story('waiting for QA, no history', { status_name: 'Ready for test', due_date: '2026-11-18' });
  // Finished in the period without a due date: outside the period, warned of.
  const readyForTestNoDueDate = story('waiting for QA, no due date', { status_name: 'Ready for test' });
  h.fake.addStatusChange(readyForTestNoDueDate, { at: '2026-11-18T04:00:00Z', from: 'In progress', to: 'Ready for test' });
  const inProgress = story('in progress', { status_name: 'In progress', due_date: '2026-11-20' });
  h.fake.addStatusChange(inProgress, { at: '2026-11-17T03:00:00Z', from: 'In progress', to: 'Ready for test' });
  h.fake.addStatusChange(inProgress, { at: '2026-11-18T03:00:00Z', from: 'Ready for test', to: 'In progress' });

  const result = await h.taigent(['tickets', ...RANGE, '--json'], { env: ENV });

  assert.equal(result.code, 0, result.stderr);
  const report = result.json<TicketsJson>();
  const finishing = (id: number) => {
    const { isFinished, finishedAt, dueStatus } = listed(report).find((ticket) => ticket.id === id)!;
    return { isFinished, finishedAt, dueStatus };
  };
  assert.deepEqual(finishing(returned.id), { isFinished: true, finishedAt: '2026-11-19T02:00:00Z', dueStatus: 'Late' });
  assert.deepEqual(finishing(doneAfterTest.id), { isFinished: true, finishedAt: '2026-11-17T09:00:00Z', dueStatus: 'On time' });
  assert.deepEqual(finishing(doneWithoutHistory.id), { isFinished: true, finishedAt: '2026-11-17T10:00:00Z', dueStatus: 'On time' });
  assert.deepEqual(finishing(readyForTestWithoutHistory.id), { isFinished: true, finishedAt: null, dueStatus: null });
  assert.deepEqual(finishing(readyForTestNoDueDate.id), { isFinished: true, finishedAt: '2026-11-18T04:00:00Z', dueStatus: 'No due date' });
  assert.deepEqual(finishing(inProgress.id), { isFinished: false, finishedAt: null, dueStatus: 'On track' });
  assert.deepEqual(report.outsidePeriod.map(({ id }) => id), [readyForTestNoDueDate.id]);
  assert.deepEqual(report.summary.finished, { total: 4, byDueStatus: { 'On time': 2, Late: 1, 'No due date': 0 }, withoutFinishingDay: 1 });
  const historyReads = h.fake.requests.filter((r) => r.path.startsWith('/history/userstory/')).map((r) => Number(r.path.split('/').at(-1)));
  assert.deepEqual(
    historyReads.sort((a, b) => a - b),
    [returned.id, doneAfterTest.id, doneWithoutHistory.id, readyForTestWithoutHistory.id, readyForTestNoDueDate.id].sort((a, b) => a - b),
    'only finished tickets have their history read',
  );
});

test('tickets gives a Late ticket its Late reason: the latest comment given with its finishing move or a later move into Ready for test or Done, or one its mover wrote within 10 minutes after; the others are warned', async (t) => {
  const h = await startHarness(t);
  const me = h.fake.user.id;
  const other = h.fake.addUser({ username: 'other' }).id;
  const alpha = h.fake.addProject({ slug: 'alpha', name: 'Alpha', members: [me, other] });
  const late = (subject: string) => addStory(h.fake, alpha.id, subject, { status_name: 'Ready for test', due_date: '2026-11-17' });
  const withReason = late('reason with the move');
  h.fake.addStatusChange(withReason, { at: '2026-11-18T03:00:00Z', from: 'In progress', to: 'Ready for test', comment: 'Chờ API bên đối tác' });
  const commentedAfter = late('commented 10 minutes after');
  h.fake.addStatusChange(commentedAfter, { at: '2026-11-18T03:00:00Z', from: 'In progress', to: 'Ready for test' });
  h.fake.addHistory(commentedAfter, { at: '2026-11-18T03:10:00Z', comment: 'Đợi môi trường UAT' });
  const commentedTooLate = late('commented 11 minutes after');
  h.fake.addStatusChange(commentedTooLate, { at: '2026-11-18T03:00:00Z', from: 'In progress', to: 'Ready for test' });
  h.fake.addHistory(commentedTooLate, { at: '2026-11-18T03:11:00Z', comment: 'Đợi môi trường UAT' });
  const commentedByOther = late('commented by someone else');
  h.fake.addStatusChange(commentedByOther, { at: '2026-11-18T03:00:00Z', from: 'In progress', to: 'Ready for test' });
  h.fake.addHistory(commentedByOther, { at: '2026-11-18T03:01:00Z', comment: 'QA ghi chú', user: other });
  // The reason of an earlier finishing move does not cover the later one.
  const finishedAgain = late('finished again without a reason');
  h.fake.addStatusChange(finishedAgain, { at: '2026-11-18T03:00:00Z', from: 'In progress', to: 'Ready for test', comment: 'Chờ API' });
  h.fake.addStatusChange(finishedAgain, { at: '2026-11-18T05:00:00Z', from: 'Ready for test', to: 'In progress' });
  h.fake.addStatusChange(finishedAgain, { at: '2026-11-19T02:00:00Z', from: 'In progress', to: 'Ready for test' });
  // Ready for test → Done keeps the finishing move: its reason still counts.
  const doneLater = addStory(h.fake, alpha.id, 'done after a late finish', { finish_date: '2026-11-19T02:30:00Z', due_date: '2026-11-17' });
  h.fake.addStatusChange(doneLater, { at: '2026-11-18T03:00:00Z', from: 'In progress', to: 'Ready for test', comment: 'Chờ dữ liệu mẫu' });
  h.fake.addStatusChange(doneLater, { at: '2026-11-19T02:30:00Z', from: 'Ready for test', to: 'Done' });
  // Finished with a reason, closed, then moved Done → Ready for test → Done with a newer reason: the newer one wins.
  const reasonAgain = addStory(h.fake, alpha.id, 'reason given again', { finish_date: '2026-11-19T02:01:00Z', due_date: '2026-11-17' });
  h.fake.addStatusChange(reasonAgain, { at: '2026-11-18T03:00:00Z', from: 'Ready', to: 'Ready for test' });
  h.fake.addHistory(reasonAgain, { at: '2026-11-18T03:00:30Z', comment: 'Đã làm xong.' });
  h.fake.addStatusChange(reasonAgain, { at: '2026-11-18T03:01:00Z', from: 'Ready for test', to: 'Done' });
  h.fake.addStatusChange(reasonAgain, { at: '2026-11-19T02:00:00Z', from: 'Done', to: 'Ready for test', comment: 'Làm xong từ trước, chỉ kéo task clear board' });
  h.fake.addStatusChange(reasonAgain, { at: '2026-11-19T02:01:00Z', from: 'Ready for test', to: 'Done', comment: 'Làm xong từ trước, chỉ kéo task clear board' });
  const onTime = addStory(h.fake, alpha.id, 'on time, no comment', { status_name: 'Ready for test', due_date: '2026-11-18' });
  h.fake.addStatusChange(onTime, { at: '2026-11-18T03:00:00Z', from: 'In progress', to: 'Ready for test' });

  const result = await h.taigent(['tickets', ...RANGE, '--json'], { env: ENV });

  assert.equal(result.code, 0, result.stderr);
  const report = result.json<TicketsJson>();
  const reasons = Object.fromEntries(report.tickets.map((ticket) => [ticket.subject, [ticket.dueStatus, ticket.lateReason]]));
  assert.deepEqual(reasons, {
    'reason with the move': ['Late', 'Chờ API bên đối tác'],
    'commented 10 minutes after': ['Late', 'Đợi môi trường UAT'],
    'commented 11 minutes after': ['Late', null],
    'commented by someone else': ['Late', null],
    'finished again without a reason': ['Late', null],
    'done after a late finish': ['Late', 'Chờ dữ liệu mẫu'],
    'reason given again': ['Late', 'Làm xong từ trước, chỉ kéo task clear board'],
    'on time, no comment': ['On time', null],
  });
  assert.deepEqual(report.warnings.lateWithoutReason, [commentedTooLate, commentedByOther, finishedAgain].map((story) => id(story)));

  const text = await h.taigent(['tickets', ...RANGE], { env: ENV });
  assert.equal(text.code, 0, text.stderr);
  assert.match(text.stdout, new RegExp(`  #${withReason.ref}  Ready for test  Late  .*reason with the move  \\(late reason: Chờ API bên đối tác\\)\\n`));
  assert.ok(text.stdout.includes(`  Late without reason: ${[commentedTooLate, commentedByOther, finishedAgain].map((story) => `alpha#${story.ref}`).join(', ')}\n`), text.stdout);
});

test('tickets takes a Done story moving to Done from its history: one Taiga kept closed since its due week, reopened and closed again later, stays a ticket of its due week', async (t) => {
  const h = await startHarness(t);
  const alpha = h.fake.addProject({ slug: 'alpha', name: 'Alpha', members: [h.fake.user.id] });
  const story = (subject: string, fields: StoryFields) => addStory(h.fake, alpha.id, subject, fields);
  // Done in July, reopened, finished and closed again in the week of 2026-11-16: Taiga kept its July closing instant.
  const reopened = ['first', 'second', 'third'].map((subject, i) => {
    const created = story(`reopened ${subject}`, { finish_date: '2026-07-10T10:52:00Z', due_date: '2026-07-09', total_points: 1 });
    h.fake.addStatusChange(created, { at: '2026-07-10T10:52:00Z', from: 'Ready for test', to: 'Done' });
    h.fake.addStatusChange(created, { at: '2026-11-12T03:27:00Z', from: 'Done', to: 'Ready' });
    h.fake.addStatusChange(created, { at: `2026-11-18T08:10:0${i}Z`, from: 'Ready', to: 'Ready for test' });
    h.fake.addStatusChange(created, { at: `2026-11-18T08:11:${10 * i + 10}Z`, from: 'Ready for test', to: 'Done' });
    return created;
  });
  // Finished in the period, closed after it.
  const closedAfter = story('finished in the period, closed after it', { finish_date: '2026-11-24T02:00:00Z', due_date: '2026-11-20' });
  h.fake.addStatusChange(closedAfter, { at: '2026-11-20T02:00:00Z', from: 'In progress', to: 'Ready for test' });
  h.fake.addStatusChange(closedAfter, { at: '2026-11-24T02:00:00Z', from: 'Ready for test', to: 'Done' });
  // Saved in the period (a comment), but every move before it.
  const editedOnly = story('closed before, edited in the period', { finish_date: '2026-11-10T02:00:00Z' });
  h.fake.addStatusChange(editedOnly, { at: '2026-11-10T02:00:00Z', from: 'In progress', to: 'Done' });
  editedOnly.modified_date = '2026-11-17T02:00:00Z';
  // Closed and last saved before the period: its history is never read.
  const untouched = story('closed and saved before', { finish_date: '2026-11-10T02:00:00Z' });
  untouched.modified_date = '2026-11-10T02:00:00Z';

  const result = await h.taigent(['tickets', ...RANGE, '--json'], { env: ENV });

  assert.equal(result.code, 0, result.stderr);
  const report = result.json<TicketsJson>();
  assert.deepEqual(
    report.tickets.map(({ id, progress, closedAt, finishedAt, dueStatus }) => ({ id, progress, closedAt, finishedAt, dueStatus })),
    [{ id: closedAfter.id, progress: 'Done', closedAt: '2026-11-24T02:00:00Z', finishedAt: '2026-11-20T02:00:00Z', dueStatus: 'On time' }],
    'due in July and finished again in the week: not carried over into the week',
  );
  assert.deepEqual(report.outsidePeriod, []);
  assert.deepEqual(report.days.find(({ date }) => date === '2026-11-18'), { date: '2026-11-18', finished: 0, effort: 0 });
  assert.deepEqual(report.notes.bulkCloses, []);
  const historyReads = h.fake.requests.filter((r) => r.path.startsWith('/history/userstory/')).map((r) => Number(r.path.split('/').at(-1)));
  assert.ok(historyReads.includes(editedOnly.id), 'a Done story without a due date saved in the period has its history read');
  assert.ok(!historyReads.includes(untouched.id), 'a Done story closed and saved before the period has no history read');
  assert.ok(!reopened.some((story) => historyReads.includes(story.id)), 'a Done story due before the period has no history read');

  // Its due week holds it, with its move to Done from its history rather than Taiga's July closing instant.
  const july = await h.taigent(['tickets', '--from', '2026-07-06', '--to', '2026-07-12', '--json'], { env: ENV });
  assert.equal(july.code, 0, july.stderr);
  const julyReport = july.json<TicketsJson>();
  assert.deepEqual(
    julyReport.tickets.map(({ id, progress, closedAt, finishedAt, dueStatus }) => ({ id, progress, closedAt, finishedAt, dueStatus })),
    [
      { id: reopened[0]!.id, progress: 'Done', closedAt: '2026-11-18T08:11:10Z', finishedAt: '2026-11-18T08:10:00Z', dueStatus: 'Late' },
      { id: reopened[1]!.id, progress: 'Done', closedAt: '2026-11-18T08:11:20Z', finishedAt: '2026-11-18T08:10:01Z', dueStatus: 'Late' },
      { id: reopened[2]!.id, progress: 'Done', closedAt: '2026-11-18T08:11:30Z', finishedAt: '2026-11-18T08:10:02Z', dueStatus: 'Late' },
    ],
  );
  assert.deepEqual(julyReport.notes.bulkCloses, [
    { count: 3, first: '2026-11-18T08:11:10Z', last: '2026-11-18T08:11:30Z', tickets: reopened.map((story) => id(story)) },
  ]);
});

test('tickets totals the period: tickets finished per finishing day, the summary by progress group and due status, and the text report', async (t) => {
  const h = await startHarness(t);
  const { tickets } = seed(h.fake);

  const result = await h.taigent(['tickets', ...RANGE, '--json'], { env: ENV });

  assert.equal(result.code, 0, result.stderr);
  const report = result.json<TicketsJson>();
  assert.deepEqual(report.days, [
    { date: '2026-11-16', finished: 1, effort: 0 },
    { date: '2026-11-17', finished: 0, effort: 0 },
    { date: '2026-11-18', finished: 2, effort: 9 },
    { date: '2026-11-19', finished: 0, effort: 0 },
    { date: '2026-11-20', finished: 0, effort: 0 },
    { date: '2026-11-21', finished: 0, effort: 0 },
    { date: '2026-11-22', finished: 0, effort: 0 },
  ]);
  assert.deepEqual(report.summary, {
    tickets: 8,
    byProgress: { Ready: 3, 'In progress': 1, 'Ready for test': 1, Done: 3 },
    finished: { total: 4, byDueStatus: { 'On time': 3, Late: 1, 'No due date': 0 }, withoutFinishingDay: 0 },
    notFinished: { total: 4, byDueStatus: { Overdue: 2, 'Due today': 1, 'On track': 1, 'No due date': 0 } },
    effort: { hours: 20, spent: { hours: 0, tickets: 0 }, points: { hours: 20, tickets: 6 }, estimate: { hours: 0, tickets: 0 } },
    projects: [
      { slug: 'alpha', name: 'Alpha', tickets: 5, method: 'kanban' },
      { slug: 'beta', name: 'Beta', tickets: 3, method: 'kanban' },
    ],
  });
  assert.deepEqual(
    report.notes.missingEffort,
    [tickets.doneBeforePeriod, tickets.doneFirstMinute].map(({ ref }) => ({ ref, project: 'alpha' })),
  );

  const text = await h.taigent(['tickets', ...RANGE], { env: ENV });
  assert.equal(text.code, 0, text.stderr);
  const lines = text.stdout.trimEnd().split('\n');
  assert.deepEqual(lines.slice(0, 4), [
    'Tickets 2026-11-16 to 2026-11-22, assigned to taigent-bot, today 2026-11-19: 8, effort 20h (Spent Time 0 tickets, points 6 tickets, Estimate 0 tickets)',
    'Progress: Ready 3, In progress 1, Ready for test 1, Done 3',
    'Not finished 4: Overdue 2, Due today 1, On track 1, No due date 0',
    'Finished 4: On time 3, Late 1, No due date 0',
  ]);
  assert.ok(lines.includes('alpha (Alpha, kanban): 5'), text.stdout);
  assert.ok(lines.includes('beta (Beta, kanban): 3'), text.stdout);
  assert.ok(
    lines.includes(
      `  #${tickets.inProgressDueToday.ref}  In progress  Due today  due 2026-11-19  not finished  3h (estimated from points)  remaining 3h, start by 2026-11-19, planned finish 2026-11-19  due today`,
    ),
    text.stdout,
  );
  assert.ok(lines.includes(`  #${tickets.doneLate.ref}  Done  Late  due 2026-11-17  finished 2026-11-18 17:00  8h (estimated from points)  done late`), text.stdout);
});

test('tickets reads every story assigned to the user, beyond the first page', async (t) => {
  const h = await startHarness(t);
  const project = h.fake.addProject({ slug: 'alpha' });
  const stories = Array.from({ length: 35 }, (_, i) => addStory(h.fake, project.id, `ready ${i}`, { status_name: 'Ready', due_date: '2026-11-20' }));

  const result = await h.taigent(['tickets', ...RANGE, '--json'], { env: ENV });

  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(
    result.json<TicketsJson>().tickets.map(({ ref }) => ref),
    stories.map(({ ref }) => ref),
  );
});

test('tickets --project keeps the tickets of that project only', async (t) => {
  const h = await startHarness(t);
  const { tickets } = seed(h.fake);

  const result = await h.taigent(['tickets', ...RANGE, '--project', 'beta', '--json'], { env: ENV });

  assert.equal(result.code, 0, result.stderr);
  const report = result.json<TicketsJson>();
  assert.equal(report.project, 'beta');
  assert.deepEqual(
    report.tickets.map(({ id }) => id),
    [tickets.readyOnTrack.id, tickets.inProgressDueToday.id, tickets.doneLate.id],
  );
  assert.deepEqual(report.plan, {
    start: '2026-11-19',
    days: [{ date: '2026-11-19', hours: 8, entries: [{ ...id(tickets.inProgressDueToday, 'beta'), hours: 3 }, { ...id(tickets.readyOnTrack, 'beta'), hours: 5 }] }],
  });
  const text = await h.taigent(['tickets', ...RANGE, '--project', 'beta'], { env: ENV });
  assert.match(text.stdout, /^Tickets 2026-11-16 to 2026-11-22 in beta, assigned to taigent-bot, today 2026-11-19: 3, /);
});

test('tickets over a period that does not hold today keeps the tickets due in it: none is carried over; the plan still holds every planned ticket', async (t) => {
  const h = await startHarness(t);
  const { tickets, outside, notInWeek } = seed(h.fake);

  const result = await h.taigent(['tickets', '--from', '2026-11-09', '--to', '2026-11-15', '--json'], { env: ENV });

  assert.equal(result.code, 0, result.stderr);
  const report = result.json<TicketsJson>();
  assert.deepEqual(
    report.tickets.map(({ id }) => id),
    [tickets.carriedReady.id, notInWeek.doneBeforeDueBefore.id, notInWeek.doneLateInWeek.id, notInWeek.doneWithoutClosingDay.id],
    'due in that week, whenever finished; the tickets due before it are not carried over into a past week',
  );
  assert.deepEqual(
    report.outsidePeriod.map(({ id }) => id),
    [tickets.readyOverdue.id, tickets.readyOnTrack.id, outside.readyDueLater.id, tickets.inProgressDueToday.id, outside.inProgressNoDueDate.id, tickets.readyForTestOnTime.id],
    'the planned tickets, Ready for test included',
  );
  assert.deepEqual(
    report.plan.days.flatMap(({ entries }) => entries.map(({ ref }) => ref)),
    [tickets.carriedReady, tickets.readyOverdue, tickets.inProgressDueToday, tickets.readyOnTrack, tickets.readyOnTrack].map(({ ref }) => ref),
  );
  assert.deepEqual(report.warnings.overdue, [id(tickets.carriedReady)]);
  assert.deepEqual(report.warnings.noEstimate, [id(outside.readyDueLater), id(outside.inProgressNoDueDate)]);
});

test('tickets --project with an unknown slug is a Taiga error (exit 5)', async (t) => {
  const h = await startHarness(t);
  seed(h.fake);

  const result = await h.taigent(['tickets', ...RANGE, '--project', 'nope', '--json'], { env: ENV });

  assert.equal(result.code, 5, result.stderr);
  assert.match(result.stderr, /project "nope" not found/);
});

test('tickets --project-name keeps the projects whose name contains the text, in any case', async (t) => {
  const h = await startHarness(t);
  const me = h.fake.user.id;
  const kms = h.fake.addProject({ slug: 'vigo-kms', name: 'Vigo - KMS', members: [me] });
  const gateway = h.fake.addProject({ slug: 'gateway', name: 'Vigo-Gateway', members: [me] });
  const aqua = h.fake.addProject({ slug: 'sd-aqua-pure', name: 'SD-AQUA PURE', members: [me] });
  const kmsStory = addStory(h.fake, kms.id, 'kms', { status_name: 'Ready', due_date: '2026-11-20' });
  const gatewayStory = addStory(h.fake, gateway.id, 'gateway', { status_name: 'In progress', due_date: '2026-11-20' });
  addStory(h.fake, aqua.id, 'aqua', { status_name: 'Ready', due_date: '2026-11-20' });

  const result = await h.taigent(['tickets', ...RANGE, '--project-name', 'VIGO', '--json'], { env: ENV });

  assert.equal(result.code, 0, result.stderr);
  const report = result.json<TicketsJson>();
  assert.equal(report.project, null);
  assert.equal(report.projectName, 'VIGO');
  assert.deepEqual(report.tickets.map(({ id }) => id).sort((a, b) => a - b), [kmsStory.id, gatewayStory.id].sort((a, b) => a - b));
  assert.deepEqual(report.summary.projects.map(({ slug }) => slug), ['gateway', 'vigo-kms']);
  const milestoneReads = h.fake.requests.filter((r) => r.path === '/milestones').map((r) => r.query.get('project'));
  assert.deepEqual(milestoneReads.sort(), [String(gateway.id), String(kms.id)].sort(), 'only the matching projects have their sprints read');
  const text = await h.taigent(['tickets', ...RANGE, '--project-name', 'vigo'], { env: ENV });
  assert.match(text.stdout, /^Tickets 2026-11-16 to 2026-11-22 in projects named \*vigo\*, assigned to taigent-bot, today 2026-11-19: 2, /);

  const none = await h.taigent(['tickets', ...RANGE, '--project-name', 'nowhere', '--json'], { env: ENV });
  assert.equal(none.code, 2, none.stderr);
  assert.match(none.stderr, /no project of yours on .* has a name containing "nowhere"/);
  for (const args of [
    ['tickets', ...RANGE, '--project-name', 'vigo', '--project', 'vigo-kms'],
    ['tickets', ...RANGE, '--project-name', ' '],
    ['notify', 'week', '--dry-run', '--project-name', 'vigo'],
  ]) {
    const misuse = await h.taigent(args, { env: ENV });
    assert.equal(misuse.code, 2, `${args.join(' ')}\n${misuse.stderr}`);
  }
});

test('tickets reports the sprints of the period you take part in: your stories and the stories holding a task of yours, with every task and who does it', async (t) => {
  const h = await startHarness(t);
  const me = h.fake.user.id;
  const other = h.fake.addUser({ username: 'other' }).id;
  const alpha = h.fake.addProject({ slug: 'alpha', name: 'Alpha', members: [me, other] });
  const beta = h.fake.addProject({ slug: 'beta', name: 'Beta', members: [me] });
  const sprint = h.fake.addMilestone({ project: alpha.id, name: 'Sprint 3', estimated_start: '2026-11-09', estimated_finish: '2026-11-20' });
  const earlier = h.fake.addMilestone({ project: alpha.id, name: 'Sprint 1', estimated_start: '2026-10-01', estimated_finish: '2026-10-14', closed: true });
  const notMine = h.fake.addMilestone({ project: alpha.id, name: 'Sprint 3b', estimated_start: '2026-11-16', estimated_finish: '2026-11-27' });
  const inSprint = (story: FakeUserStory, milestone: number) => Object.assign(story, { milestone });
  const task = (subject: string, fields: { story?: FakeUserStory; milestone: number; assignedTo: number | null; closedAt?: string }) =>
    Object.assign(h.fake.addTask({ project: alpha.id, subject, ...(fields.story && { user_story: fields.story.id }) }), {
      milestone: fields.milestone,
      assigned_to: fields.assignedTo,
      is_closed: fields.closedAt !== undefined,
      finished_date: fields.closedAt ?? null,
    });
  const shared = inSprint(addStory(h.fake, alpha.id, 'shared story', { status_name: 'In progress', assigned: [other] }), sprint.id);
  const myTask = task('my part', { story: shared, milestone: sprint.id, assignedTo: me, closedAt: '2026-11-18T03:00:00Z' });
  const otherTask = task('their part', { story: shared, milestone: sprint.id, assignedTo: other });
  const mine = inSprint(addStory(h.fake, alpha.id, 'my story', { status_name: 'In progress', assigned: [me], due_date: '2026-11-20', total_points: 3 }), sprint.id);
  const unassigned = task('nobody yet', { story: mine, milestone: sprint.id, assignedTo: null });
  const theirs = inSprint(addStory(h.fake, alpha.id, 'not mine', { status_name: 'Ready', assigned: [other] }), sprint.id);
  task('theirs only', { story: theirs, milestone: sprint.id, assignedTo: other, closedAt: '2026-11-17T03:00:00Z' });
  const loose = task('chore', { milestone: sprint.id, assignedTo: me });
  inSprint(addStory(h.fake, alpha.id, 'earlier', { status_name: 'Ready', assigned: [me] }), earlier.id);
  task('earlier task', { milestone: earlier.id, assignedTo: me });
  task('other sprint', { story: inSprint(addStory(h.fake, alpha.id, 'other sprint story', { status_name: 'Ready', assigned: [other] }), notMine.id), milestone: notMine.id, assignedTo: other });
  addStory(h.fake, beta.id, 'kanban', { status_name: 'Ready' });

  const result = await h.taigent(['tickets', ...RANGE, '--json'], { env: ENV });

  assert.equal(result.code, 0, result.stderr);
  const report = result.json<TicketsJson>();
  const sprintTask = (created: typeof myTask, assignee: string | null, yours: boolean, closedAt: string | null = null): SprintTaskJson => ({
    id: created.id,
    ref: created.ref,
    subject: created.subject,
    status: closedAt === null ? 'New' : 'Closed',
    isClosed: closedAt !== null,
    assignee,
    yours,
    closedAt,
    closedInPeriod: closedAt !== null,
    spentTime: null,
    estimate: null,
  });
  assert.deepEqual(report.sprints, [
    {
      project: { id: alpha.id, slug: 'alpha', name: 'Alpha' },
      id: sprint.id,
      name: 'Sprint 3',
      start: '2026-11-09',
      finish: '2026-11-20',
      closed: false,
      totals: { stories: 3, storiesClosed: 0, tasks: 5, tasksClosed: 2 },
      yourTasks: { total: 2, closed: 1, closedInPeriod: 1, spentTime: null, estimate: null, spentInPeriod: null },
      stories: [
        {
          id: shared.id,
          ref: shared.ref,
          subject: 'shared story',
          status: 'In progress',
          isClosed: false,
          assignees: ['other'],
          yours: false,
          people: ['other', 'taigent-bot'],
          tasks: [sprintTask(myTask, 'taigent-bot', true, '2026-11-18T03:00:00Z'), sprintTask(otherTask, 'other', false)],
        },
        { id: mine.id, ref: mine.ref, subject: 'my story', status: 'In progress', isClosed: false, assignees: ['taigent-bot'], yours: true, people: ['taigent-bot'], tasks: [sprintTask(unassigned, null, false)] },
      ],
      tasksWithoutStory: [sprintTask(loose, 'taigent-bot', true)],
    },
  ]);
  assert.equal(report.tickets.find((ticket) => ticket.id === mine.id)!.sprint, sprint.id);
  assert.ok(
    !h.fake.requests.some((r) => (r.path === '/tasks' || r.path === '/userstories') && r.query.get('project') === String(beta.id)),
    'a project without a sprint in the period has no stories or tasks read',
  );

  const text = await h.taigent(['tickets', ...RANGE], { env: ENV });
  assert.equal(text.code, 0, text.stderr);
  const lines = text.stdout.trimEnd().split('\n');
  const at = lines.indexOf('Sprints:');
  assert.deepEqual(lines.slice(at, at + 8), [
    'Sprints:',
    '  alpha Sprint 3, 2026-11-09 to 2026-11-20: stories 0/3 closed, tasks 2/5 closed; your tasks 1/2 closed, 1 in the period',
    `    #${shared.ref}  In progress  other, taigent-bot  shared story`,
    `      #${myTask.ref}  Closed  taigent-bot (you)  closed 2026-11-18 10:00  my part`,
    `      #${otherTask.ref}  New  other  their part`,
    `    #${mine.ref}  In progress  taigent-bot  my story`,
    `      #${unassigned.ref}  New  unassigned  nobody yet`,
    '    No story:',
  ]);
});

test('tickets --project --sprint current reports the current sprint alone: its days are the period, its stories the tickets, it the only sprint work', async (t) => {
  const h = await startHarness(t);
  const me = h.fake.user.id;
  const alpha = h.fake.addProject({ slug: 'alpha', name: 'Alpha', members: [me] });
  // Today is 2026-11-19: Sprint 1 is the latest sprint started by then; Sprint 0 holds today too but started earlier.
  const sprint0 = h.fake.addMilestone({ project: alpha.id, name: 'Sprint 0', estimated_start: '2026-11-02', estimated_finish: '2026-12-25', closed: true });
  const sprint1 = h.fake.addMilestone({ project: alpha.id, name: 'Sprint 1', estimated_start: '2026-11-09', estimated_finish: '2026-11-20' });
  const sprint2 = h.fake.addMilestone({ project: alpha.id, name: 'Sprint 2', estimated_start: '2026-11-23', estimated_finish: '2026-12-04' });
  const inSprint = (story: FakeUserStory, milestone: number | null) => Object.assign(story, { milestone });
  const working = inSprint(addStory(h.fake, alpha.id, 'in the sprint', { status_name: 'In progress' }), sprint1.id);
  // Finished before this week, still in the sprint's days.
  const doneEarly = inSprint(addStory(h.fake, alpha.id, 'done in the first week', { finish_date: '2026-11-10T03:00:00Z' }), sprint1.id);
  const next = inSprint(addStory(h.fake, alpha.id, 'next sprint', { status_name: 'Ready' }), sprint2.id);
  inSprint(addStory(h.fake, alpha.id, 'older sprint', { status_name: 'In progress' }), sprint0.id);
  // Due in the sprint's days, but in no sprint: not a ticket of the sprint.
  inSprint(addStory(h.fake, alpha.id, 'backlog', { status_name: 'Ready', due_date: '2026-11-18' }), null);
  // In the sprint, due after its last day: a ticket of the sprint, warned of.
  const dueAfter = inSprint(addStory(h.fake, alpha.id, 'due after the sprint', { status_name: 'Ready', due_date: '2026-11-25' }), sprint1.id);
  Object.assign(h.fake.addTask({ project: alpha.id, subject: 'my task', user_story: working.id }), { milestone: sprint1.id, assigned_to: me });

  const result = await h.taigent(['tickets', '--project', 'alpha', '--sprint', 'current', '--json'], { env: ENV });

  assert.equal(result.code, 0, result.stderr);
  const report = result.json<TicketsJson>();
  assert.equal(report.sprint, 'current');
  assert.deepEqual(report.selectedSprints, [{ project: { id: alpha.id, slug: 'alpha', name: 'Alpha' }, id: sprint1.id, name: 'Sprint 1', start: '2026-11-09', finish: '2026-11-20', closed: false }]);
  assert.deepEqual([report.range.from, report.range.to], ['2026-11-09', '2026-11-20']);
  assert.deepEqual(report.tickets.map(({ id }) => id), [dueAfter.id, working.id, doneEarly.id]);
  assert.deepEqual(report.warnings.dueOutsideSprint, [id(dueAfter)]);
  assert.deepEqual(report.summary.projects, [{ slug: 'alpha', name: 'Alpha', tickets: 3, method: 'scrum' }]);
  assert.equal(report.days.length, 12);
  assert.deepEqual(report.sprints.map(({ name }) => name), ['Sprint 1']);
  assert.deepEqual(report.sprints[0]!.stories.map(({ id }) => id), [working.id, doneEarly.id, dueAfter.id]);

  const named = await h.taigent(['tickets', '--project', 'alpha', '--sprint', 'sprint 2', '--json'], { env: ENV });
  assert.equal(named.code, 0, named.stderr);
  const nextReport = named.json<TicketsJson>();
  assert.deepEqual([nextReport.range.from, nextReport.range.to], ['2026-11-23', '2026-12-04']);
  assert.deepEqual(nextReport.tickets.map(({ id }) => id), [next.id]);

  const text = await h.taigent(['tickets', '--project', 'alpha', '--sprint', 'current'], { env: ENV });
  assert.ok(text.stdout.split('\n').includes('Sprint current: alpha Sprint 1, 2026-11-09 to 2026-11-20'), text.stdout);
});

test('tickets --sprint without a sprint to report: a Kanban project, a sprint not started or not there is exit 2 (sprint); misuse is a usage error', async (t) => {
  const h = await startHarness(t);
  const me = h.fake.user.id;
  h.fake.addProject({ slug: 'board', name: 'Board', members: [me], modules: { is_backlog_activated: false } });
  const later = h.fake.addProject({ slug: 'later', name: 'Later', members: [me] });
  h.fake.addMilestone({ project: later.id, name: 'Sprint 1', estimated_start: '2026-11-23', estimated_finish: '2026-12-04' });
  // Backlog on, but its last sprint finished more than 7 days before today (2026-11-19): run on a board since.
  const former = h.fake.addProject({ slug: 'former', name: 'Former', members: [me] });
  h.fake.addMilestone({ project: former.id, name: 'Sprint 4', estimated_start: '2026-10-26', estimated_finish: '2026-11-11', closed: true });

  for (const [args, message] of [
    [['--project', 'board', '--sprint', 'current'], /project board is run on a Kanban board/],
    [['--project', 'former', '--sprint', 'current'], /project former is run on a Kanban board/],
    [['--project', 'later', '--sprint', 'current'], /no sprint of project later has started by 2026-11-19/],
    [['--project', 'later', '--sprint', 'Sprint 9'], /project later has no sprint named "Sprint 9"/],
  ] as const) {
    const result = await h.taigent(['tickets', ...args, '--json'], { env: ENV });
    assert.equal(result.code, 2, result.stderr);
    const { error } = result.json<{ error: { kind: string; message: string } }>();
    assert.equal(error.kind, 'sprint');
    assert.match(error.message, message);
  }
  // A sprint named is reported even in a project no longer run in sprints.
  const named = await h.taigent(['tickets', '--project', 'former', '--sprint', 'Sprint 4', '--json'], { env: ENV });
  assert.equal(named.code, 0, named.stderr);
  const { range } = named.json<TicketsJson>();
  assert.deepEqual([range.from, range.to], ['2026-10-26', '2026-11-11']);
  for (const args of [
    ['tickets', ...RANGE, '--sprint', 'Sprint 1'],
    ['tickets', ...RANGE, '--project', 'later', '--sprint', 'current'],
    ['tickets', '--sprint', 'current'],
    ['tickets', '--project', 'later', '--sprint', ' '],
    ['report', '--project', 'later', '--sprint', 'current'],
  ]) {
    const misuse = await h.taigent(args, { env: ENV });
    assert.equal(misuse.code, 2, `${args.join(' ')}\n${misuse.stderr}`);
  }
});

test('tickets marks each project scrum or kanban; --sprint current keeps each scrum project to its current sprint and a kanban project to the period', async (t) => {
  const h = await startHarness(t);
  const me = h.fake.user.id;
  const scrum = h.fake.addProject({ slug: 'scrum', name: 'Scrum', members: [me] });
  const board = h.fake.addProject({ slug: 'board', name: 'Board', members: [me], modules: { is_backlog_activated: false } });
  const former = h.fake.addProject({ slug: 'former', name: 'Former', members: [me] });
  const current = h.fake.addMilestone({ project: scrum.id, name: 'Sprint 4', estimated_start: '2026-11-16', estimated_finish: '2026-11-27' });
  const next = h.fake.addMilestone({ project: scrum.id, name: 'Sprint 5', estimated_start: '2026-11-30', estimated_finish: '2026-12-11' });
  // A project with the Backlog module off has no sprint work, even from a sprint left in it.
  const leftover = h.fake.addMilestone({ project: board.id, name: 'Old sprint', estimated_start: '2026-11-16', estimated_finish: '2026-11-27' });
  // Its sprints all finished long ago: run on a board now, its stories reported by the period.
  const old = h.fake.addMilestone({ project: former.id, name: 'Sprint 2', estimated_start: '2026-08-03', estimated_finish: '2026-08-14', closed: true });
  const sprintStory = Object.assign(addStory(h.fake, scrum.id, 'this sprint', { status_name: 'In progress' }), { milestone: current.id });
  Object.assign(addStory(h.fake, scrum.id, 'next sprint', { status_name: 'Ready' }), { milestone: next.id });
  // A Scrum project's stories go by sprint, even without --sprint: one due this week but in no sprint is not a ticket of it.
  const backlog = addStory(h.fake, scrum.id, 'backlog, due this week', { status_name: 'Ready', due_date: '2026-11-20' });
  const boardStory = Object.assign(addStory(h.fake, board.id, 'on the board', { status_name: 'Ready', due_date: '2026-11-20' }), { milestone: leftover.id });
  const formerStory = Object.assign(addStory(h.fake, former.id, 'left in an old sprint', { status_name: 'In progress', due_date: '2026-11-20' }), { milestone: old.id });

  const plain = await h.taigent(['tickets', ...RANGE, '--json'], { env: ENV });
  assert.equal(plain.code, 0, plain.stderr);
  const all = plain.json<TicketsJson>();
  assert.deepEqual(all.summary.projects.map(({ slug, method }) => [slug, method]), [['board', 'kanban'], ['former', 'kanban'], ['scrum', 'scrum']]);
  assert.deepEqual(all.tickets.map(({ id }) => id).sort((a, b) => a - b), [sprintStory.id, boardStory.id, formerStory.id].sort((a, b) => a - b));
  assert.ok(all.outsidePeriod.some((ticket) => ticket.id === backlog.id));
  assert.deepEqual(all.sprints.map(({ project, name }) => [project.slug, name]), [['scrum', 'Sprint 4']]);

  const result = await h.taigent(['tickets', ...RANGE, '--sprint', 'current', '--json'], { env: ENV });

  assert.equal(result.code, 0, result.stderr);
  const report = result.json<TicketsJson>();
  assert.deepEqual([report.range.from, report.range.to], ['2026-11-16', '2026-11-22']);
  assert.deepEqual(report.selectedSprints.map(({ project, name }) => [project.slug, name]), [['scrum', 'Sprint 4']]);
  assert.deepEqual(report.tickets.map(({ id }) => id).sort((a, b) => a - b), [sprintStory.id, boardStory.id, formerStory.id].sort((a, b) => a - b));
  assert.deepEqual(report.sprints.map(({ project, name }) => [project.slug, name]), [['scrum', 'Sprint 4']]);
});

test('tickets gives each ticket its effort: Spent Time found by name per project, else total points', async (t) => {
  const h = await startHarness(t);
  const me = h.fake.user.id;
  const alpha = h.fake.addProject({ slug: 'alpha', name: 'Alpha', members: [me] });
  const beta = h.fake.addProject({ slug: 'beta', name: 'Beta', members: [me] });
  const gamma = h.fake.addProject({ slug: 'gamma', name: 'Gamma', members: [me] });
  const alphaSpent = h.fake.addCustomAttribute({ itemType: 'userstory', project: alpha.id, name: 'Spent Time', type: 'number' });
  const betaNotes = h.fake.addCustomAttribute({ itemType: 'userstory', project: beta.id, name: 'Notes' });
  const betaSpent = h.fake.addCustomAttribute({ itemType: 'userstory', project: beta.id, name: ' spent time ', type: 'number' });
  h.fake.addCustomAttribute({ itemType: 'task', project: gamma.id, name: 'Spent Time', type: 'number' });
  const story = (project: number, subject: string, fields: StoryFields, values?: Record<string, unknown>) => {
    const created = addStory(h.fake, project, subject, { status_name: 'In progress', due_date: '2026-11-20', ...fields });
    if (values) h.fake.editAttributeValues('userstory', created.id, values);
    return created;
  };
  const spent = story(alpha.id, 'spent', { total_points: 8 }, { [alphaSpent.id]: 3.5 });
  const spentZero = story(alpha.id, 'spent zero', { total_points: 8 }, { [alphaSpent.id]: 0 });
  const spentEmpty = story(alpha.id, 'spent empty', { total_points: 5 });
  const missing = story(alpha.id, 'missing', {}, { [alphaSpent.id]: null });
  // Beta's Spent Time has another id: alpha's id in beta's values is not its Spent Time.
  const otherId = story(beta.id, 'other id', { total_points: 1 }, { [alphaSpent.id]: 99, [betaNotes.id]: 'n', [betaSpent.id]: 4 });
  const notANumber = story(beta.id, 'not a number', { total_points: 2.5 }, { [betaSpent.id]: 'two' });
  // Gamma has no user story attribute "Spent Time" (only a task one).
  const noAttribute = story(gamma.id, 'no attribute', { total_points: 2 });
  const noAttributeMissing = story(gamma.id, 'no attribute, no points', {});

  const result = await h.taigent(['tickets', ...RANGE, '--json'], { env: ENV });

  assert.equal(result.code, 0, result.stderr);
  const report = result.json<TicketsJson>();
  const effort = (id: number) => {
    const ticket = report.tickets.find((ticket) => ticket.id === id)!;
    return [ticket.effort, ticket.effortSource];
  };
  assert.deepEqual(effort(spent.id), [3.5, 'spent']);
  assert.deepEqual(effort(spentZero.id), [0, 'spent']);
  assert.deepEqual(effort(spentEmpty.id), [5, 'points']);
  assert.deepEqual(effort(missing.id), [null, null]);
  assert.deepEqual(effort(otherId.id), [4, 'spent']);
  assert.deepEqual(effort(notANumber.id), [2.5, 'points']);
  assert.deepEqual(effort(noAttribute.id), [2, 'points']);
  assert.deepEqual(effort(noAttributeMissing.id), [null, null]);
  assert.deepEqual(
    [...report.notes.missingEffort].sort((a, b) => a.ref - b.ref),
    [
      { ref: missing.ref, project: 'alpha' },
      { ref: noAttributeMissing.ref, project: 'gamma' },
    ].sort((a, b) => a.ref - b.ref),
  );
  assert.ok(
    !h.fake.requests.some((r) => r.path.startsWith('/userstories/custom-attributes-values/') && [noAttribute.id, noAttributeMissing.id].some((id) => r.path.endsWith(`/${id}`))),
    'no values read where the project has no Spent Time',
  );

  const text = await h.taigent(['tickets', ...RANGE], { env: ENV });
  assert.equal(text.code, 0, text.stderr);
  const line = (subject: string) => text.stdout.split('\n').find((l) => l.endsWith(`  ${subject}`))!;
  assert.match(line('spent'), /  3\.5h  /);
  assert.match(line('spent empty'), /  5h \(estimated from points\)  /);
  assert.match(line('missing'), /  no effort  /);
});

test("tickets reads Spent Time and Estimate from custom fields: the story's own, else the sum of its tasks', and each task's in the sprints", async (t) => {
  const h = await startHarness(t);
  const me = h.fake.user.id;
  const other = h.fake.addUser({ username: 'other' }).id;
  const alpha = h.fake.addProject({ slug: 'alpha', name: 'Alpha', members: [me, other] });
  const storySpent = h.fake.addCustomAttribute({ itemType: 'userstory', project: alpha.id, name: 'Spent Time', type: 'number' });
  const storyEstimate = h.fake.addCustomAttribute({ itemType: 'userstory', project: alpha.id, name: 'Estimate', type: 'number' });
  const taskSpent = h.fake.addCustomAttribute({ itemType: 'task', project: alpha.id, name: 'Spent Time', type: 'number' });
  const taskEstimate = h.fake.addCustomAttribute({ itemType: 'task', project: alpha.id, name: ' estimate ', type: 'number' });
  const sprint = h.fake.addMilestone({ project: alpha.id, name: 'Sprint 1', estimated_start: '2026-11-16', estimated_finish: '2026-11-27' });
  // Every story is in the sprint: the project is run in sprints, its Period's tickets are the sprint's stories.
  const story = (subject: string, fields: StoryFields, values?: Record<string, unknown>) => {
    const created = Object.assign(addStory(h.fake, alpha.id, subject, { status_name: 'In progress', due_date: '2026-11-20', ...fields }), { milestone: sprint.id });
    if (values) h.fake.editAttributeValues('userstory', created.id, values);
    return created;
  };
  const task = (parent: FakeUserStory, assignedTo: number, values: Record<string, unknown>, closedAt?: string) => {
    const created = Object.assign(h.fake.addTask({ project: alpha.id, subject: `task of ${parent.subject}`, user_story: parent.id }), {
      milestone: parent.milestone ?? null,
      assigned_to: assignedTo,
      is_closed: closedAt !== undefined,
      finished_date: closedAt ?? null,
    });
    h.fake.editAttributeValues('task', created.id, values);
    return created;
  };
  const ownEstimate = story('own estimate', {}, { [storySpent.id]: 2, [storyEstimate.id]: 6 });
  const pointsFirst = story('points first', { total_points: 3 }, { [storyEstimate.id]: 9 });
  const fromTasks = story('from tasks', {});
  const myTask = task(fromTasks, me, { [taskSpent.id]: 3, [taskEstimate.id]: 4 }, '2026-11-18T03:00:00Z');
  const theirTask = task(fromTasks, other, { [taskSpent.id]: 1.5, [taskEstimate.id]: 2 });
  const estimateOnly = story('estimate only', {});
  task(estimateOnly, other, { [taskEstimate.id]: 5 });
  // The story's own Spent Time wins: its task's Spent Time is the same work, never added to it.
  const ownSpent = story('own spent', {}, { [storySpent.id]: 8 });
  task(ownSpent, other, { [taskSpent.id]: 8, [taskEstimate.id]: 8 });

  const result = await h.taigent(['tickets', ...RANGE, '--json'], { env: ENV });

  assert.equal(result.code, 0, result.stderr);
  const report = result.json<TicketsJson>();
  const work = (created: FakeUserStory) => {
    const { effort, effortSource, spentTime, spentSource, estimate, estimateSource, remainingWork } = report.tickets.find((ticket) => ticket.id === created.id)!;
    return { effort, effortSource, spentTime, spentSource, estimate, estimateSource, remainingWork };
  };
  assert.deepEqual(work(ownEstimate), { effort: 2, effortSource: 'spent', spentTime: 2, spentSource: 'story', estimate: 6, estimateSource: 'estimate', remainingWork: 4 });
  assert.deepEqual(work(pointsFirst), { effort: 3, effortSource: 'points', spentTime: null, spentSource: null, estimate: 3, estimateSource: 'points', remainingWork: 3 });
  assert.deepEqual(work(fromTasks), { effort: 4.5, effortSource: 'spent', spentTime: 4.5, spentSource: 'tasks', estimate: 6, estimateSource: 'tasks', remainingWork: 1.5 });
  assert.deepEqual(work(estimateOnly), { effort: 5, effortSource: 'estimate', spentTime: null, spentSource: null, estimate: 5, estimateSource: 'tasks', remainingWork: 5 });
  assert.deepEqual(work(ownSpent), { effort: 8, effortSource: 'spent', spentTime: 8, spentSource: 'story', estimate: 8, estimateSource: 'tasks', remainingWork: 0 });
  assert.deepEqual(report.summary.effort, { hours: 22.5, spent: { hours: 14.5, tickets: 3 }, points: { hours: 3, tickets: 1 }, estimate: { hours: 5, tickets: 1 } });
  assert.deepEqual(report.warnings.noEstimate, []);
  const [sprintWork] = report.sprints;
  assert.deepEqual(sprintWork!.yourTasks, { total: 1, closed: 1, closedInPeriod: 1, spentTime: 3, estimate: 4, spentInPeriod: 3 });
  assert.deepEqual(
    sprintWork!.stories.find((sprintStory) => sprintStory.id === fromTasks.id)!.tasks.map(({ id, spentTime, estimate }) => ({ id, spentTime, estimate })),
    [
      { id: myTask.id, spentTime: 3, estimate: 4 },
      { id: theirTask.id, spentTime: 1.5, estimate: 2 },
    ],
  );

  const text = await h.taigent(['tickets', ...RANGE], { env: ENV });
  assert.equal(text.code, 0, text.stderr);
  const line = (subject: string) => text.stdout.split('\n').find((l) => l.endsWith(`  ${subject}`))!;
  assert.match(line('own estimate'), /  2h  remaining 4h/);
  assert.match(line('from tasks'), /  4\.5h \(from tasks\)  /);
  assert.match(line('estimate only'), /  5h \(estimated from tasks' Estimate\)  /);
  assert.match(text.stdout, /your tasks 1\/1 closed, 1 in the period; spent 3h, estimate 4h, spent 3h on those closed in the period/);
  assert.match(line('task of from tasks'), /closed 2026-11-18 10:00  spent 3h, estimate 4h  task of from tasks$/);
});

test('tickets notes bulk closes: 3 or more tickets each closed within 60 seconds of the previous one', async (t) => {
  const h = await startHarness(t);
  const alpha = h.fake.addProject({ slug: 'alpha', name: 'Alpha', members: [h.fake.user.id] });
  const closedAt = (seconds: number) => new Date(Date.parse('2026-11-18T02:00:00Z') + seconds * 1000).toISOString();
  const story = (subject: string, fields: StoryFields) => addStory(h.fake, alpha.id, subject, { due_date: '2026-11-20', ...fields });
  // Added out of order: the groups follow the closing time.
  const second = [170, 161, 200].map((s) => story(`second ${s}`, { finish_date: closedAt(s) }));
  const first = [0, 30, 90, 100].map((s) => story(`first ${s}`, { finish_date: closedAt(s) }));
  story('pair 1', { finish_date: closedAt(1000) });
  story('pair 2', { finish_date: closedAt(1010) });
  story('alone', { finish_date: '2026-11-17T02:00:00Z' });
  story('waiting for QA', { status_name: 'Ready for test' });
  story('ready', { status_name: 'Ready' });

  const result = await h.taigent(['tickets', ...RANGE, '--json'], { env: ENV });

  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(result.json<TicketsJson>().notes.bulkCloses, [
    { count: 4, first: closedAt(0), last: closedAt(100), tickets: first.map(({ ref }) => ({ ref, project: 'alpha' })) },
    { count: 3, first: closedAt(161), last: closedAt(200), tickets: [second[1]!, second[0]!, second[2]!].map(({ ref }) => ({ ref, project: 'alpha' })) },
  ]);
});

test('tickets without a valid day range or TAIGENT_NOW is a usage error that never contacts Taiga (exit 2)', async (t) => {
  const h = await startHarness(t);

  for (const args of [
    ['tickets', '--from', '2026-11-16'],
    ['tickets', '--to', '2026-11-22'],
    ['tickets', '--from', '2026-02-30', '--to', '2026-03-01'],
    ['tickets', '--from', '16/11/2026', '--to', '2026-11-22'],
    ['tickets', '--from', '2026-11-23', '--to', '2026-11-22'],
    ['plan', '--project', 'alpha', ...RANGE],
    ['validate', ...RANGE],
  ]) {
    const result = await h.taigent(args);
    assert.equal(result.code, 2, `${args.join(' ')}\n${result.stderr}`);
  }
  for (const now of ['2026-11-19', '2026-11-19T10:00:00', 'tomorrow', '2026-13-19T10:00:00Z']) {
    const result = await h.taigent(['tickets', ...RANGE], { env: { TZ, TAIGENT_NOW: now } });
    assert.equal(result.code, 2, `TAIGENT_NOW=${now}\n${result.stderr}`);
    assert.match(result.stderr, /TAIGENT_NOW must be an ISO 8601 instant with an offset/);
  }
  assert.deepEqual(h.fake.requests, []);
});

test('TAIGENT_NOW with an offset sets today in the local time zone', async (t) => {
  const h = await startHarness(t);
  const alpha = h.fake.addProject({ slug: 'alpha', members: [h.fake.user.id] });
  const story = addStory(h.fake, alpha.id, 'due on the 20th', { status_name: 'Ready', due_date: '2026-11-20' });

  // 2026-11-19 23:30 in UTC+0 is already 2026-11-20 06:30 in UTC+7.
  const result = await h.taigent(['tickets', ...RANGE, '--json'], { env: { TZ, TAIGENT_NOW: '2026-11-19T23:30:00+00:00' } });

  assert.equal(result.code, 0, result.stderr);
  const report = result.json<TicketsJson>();
  assert.equal(report.today, '2026-11-20');
  assert.equal(report.generatedAt, '2026-11-19T23:30:00.000Z');
  assert.equal(report.tickets.find((ticket) => ticket.id === story.id)!.dueStatus, 'Due today');
});

test('tickets gives each ticket not finished its remaining work, points less Spent Time, never below zero; tickets without a due date or points stay out of the plan as warnings', async (t) => {
  const h = await startHarness(t);
  const alpha = h.fake.addProject({ slug: 'alpha', name: 'Alpha', members: [h.fake.user.id] });
  const spentTime = h.fake.addCustomAttribute({ itemType: 'userstory', project: alpha.id, name: 'Spent Time', type: 'number' });
  const story = (subject: string, fields: StoryFields, spent?: number) => {
    const created = addStory(h.fake, alpha.id, subject, fields);
    if (spent !== undefined) h.fake.editAttributeValues('userstory', created.id, { [spentTime.id]: spent });
    return created;
  };
  const halfDone = story('half done', { status_name: 'In progress', due_date: '2026-11-20', total_points: 8 }, 3);
  const overSpent = story('over spent', { status_name: 'In progress', due_date: '2026-11-20', total_points: 2 }, 5);
  const notStarted = story('not started', { status_name: 'Ready', due_date: '2026-11-23', total_points: 4 });
  const noDueDate = story('no due date', { status_name: 'Ready', total_points: 3 });
  const noPoints = story('no points', { status_name: 'Ready', due_date: '2026-11-20' }, 2);
  const neither = story('neither', { status_name: 'In progress' });
  const finished = story('waiting for QA', { status_name: 'Ready for test', due_date: '2026-11-20', total_points: 5 }, 1);

  const result = await h.taigent(['tickets', ...RANGE, '--json'], { env: ENV });

  assert.equal(result.code, 0, result.stderr);
  const report = result.json<TicketsJson>();
  const work = (story: FakeUserStory) => {
    const { points, spentTime, remainingWork, plannedFinishDay } = listed(report).find((ticket) => ticket.id === story.id)!;
    return { points, spentTime, remainingWork, plannedFinishDay };
  };
  assert.deepEqual(work(halfDone), { points: 8, spentTime: 3, remainingWork: 5, plannedFinishDay: '2026-11-19' });
  assert.deepEqual(work(overSpent), { points: 2, spentTime: 5, remainingWork: 0, plannedFinishDay: '2026-11-19' });
  assert.deepEqual(work(notStarted), { points: 4, spentTime: null, remainingWork: 4, plannedFinishDay: '2026-11-20' });
  assert.deepEqual(work(noDueDate), { points: 3, spentTime: null, remainingWork: 3, plannedFinishDay: null });
  assert.deepEqual(work(noPoints), { points: null, spentTime: 2, remainingWork: null, plannedFinishDay: null });
  assert.deepEqual(work(neither), { points: null, spentTime: null, remainingWork: null, plannedFinishDay: null });
  assert.deepEqual(work(finished), { points: 5, spentTime: 1, remainingWork: null, plannedFinishDay: null });
  assert.deepEqual(report.plan, {
    start: '2026-11-19',
    days: [
      { date: '2026-11-19', hours: 8, entries: [{ ...id(halfDone), hours: 5 }, { ...id(notStarted), hours: 3 }] },
      { date: '2026-11-20', hours: 1, entries: [{ ...id(notStarted), hours: 1 }] },
    ],
  });
  assert.deepEqual(report.warnings.noDueDate, [id(noDueDate), id(neither)]);
  assert.deepEqual(report.warnings.noEstimate, [id(noPoints), id(neither)]);
});

test('tickets plans by due date, In progress first on the same date, splitting tickets over working days from today, or from the next working day after 17:00 and on weekends', async (t) => {
  const h = await startHarness(t);
  const alpha = h.fake.addProject({ slug: 'alpha', name: 'Alpha', members: [h.fake.user.id] });
  const story = (subject: string, fields: StoryFields) => addStory(h.fake, alpha.id, subject, fields);
  const later = story('due later', { status_name: 'Ready', due_date: '2026-11-25', total_points: 8 });
  const ready = story('ready', { status_name: 'Ready', due_date: '2026-11-24', total_points: 6 });
  const inProgress = story('in progress', { status_name: 'In progress', due_date: '2026-11-24', total_points: 6 });
  const planAt = async (now: string) => {
    const result = await h.taigent(['tickets', ...RANGE, '--json'], { env: { TZ, TAIGENT_NOW: now } });
    assert.equal(result.code, 0, result.stderr);
    return result.json<TicketsJson>().plan;
  };

  // Thursday 16:59: today still counts, and Friday's leftover goes on to Monday.
  assert.deepEqual(await planAt('2026-11-19T16:59:00+07:00'), {
    start: '2026-11-19',
    days: [
      { date: '2026-11-19', hours: 8, entries: [{ ...id(inProgress), hours: 6 }, { ...id(ready), hours: 2 }] },
      { date: '2026-11-20', hours: 8, entries: [{ ...id(ready), hours: 4 }, { ...id(later), hours: 4 }] },
      { date: '2026-11-23', hours: 4, entries: [{ ...id(later), hours: 4 }] },
    ],
  });
  // Thursday 17:00: the plan starts on Friday.
  assert.deepEqual((await planAt('2026-11-19T17:00:00+07:00')).days.map(({ date, hours }) => [date, hours]), [
    ['2026-11-20', 8],
    ['2026-11-23', 8],
    ['2026-11-24', 4],
  ]);
  // Friday evening, Saturday and Sunday: the plan starts on Monday.
  for (const now of ['2026-11-20T18:00:00+07:00', '2026-11-21T10:00:00+07:00', '2026-11-22T08:00:00+07:00']) {
    assert.equal((await planAt(now)).start, '2026-11-23', now);
  }
});

test('tickets gives each planned ticket its latest start day, counted back from its due date, and warns of a Ready ticket on or after it', async (t) => {
  const h = await startHarness(t);
  const alpha = h.fake.addProject({ slug: 'alpha', name: 'Alpha', members: [h.fake.user.id] });
  const story = (subject: string, fields: StoryFields) => addStory(h.fake, alpha.id, subject, fields);
  const tenPoints = story('10 points due Friday', { status_name: 'Ready', due_date: '2026-11-20', total_points: 10 });
  const dueMonday = story('9 points due Monday', { status_name: 'Ready', due_date: '2026-11-23', total_points: 9 });
  const dueSunday = story('due Sunday', { status_name: 'Ready', due_date: '2026-11-22', total_points: 4 });
  const started = story('started', { status_name: 'In progress', due_date: '2026-11-20', total_points: 16 });
  const overdue = story('overdue', { status_name: 'Ready', due_date: '2026-11-18', total_points: 1 });

  const result = await h.taigent(['tickets', ...RANGE, '--json'], { env: ENV });

  assert.equal(result.code, 0, result.stderr);
  const report = result.json<TicketsJson>();
  const latestStart = (story: FakeUserStory) => listed(report).find((ticket) => ticket.id === story.id)!.latestStartDay;
  assert.equal(latestStart(tenPoints), '2026-11-19');
  assert.equal(latestStart(dueMonday), '2026-11-20');
  assert.equal(latestStart(dueSunday), '2026-11-20');
  assert.equal(latestStart(started), '2026-11-19');
  assert.equal(latestStart(overdue), '2026-11-18');
  assert.deepEqual(report.warnings.lateStart, [id(overdue), id(tenPoints)]);
  assert.deepEqual(report.warnings.overdue, [id(overdue)]);
});

test('tickets flags a ticket At risk when the plan finishes it after its due date, with the tickets sharing its days and a re-plan entry; an Overdue ticket too', async (t) => {
  const h = await startHarness(t);
  const me = h.fake.user.id;
  const alpha = h.fake.addProject({ slug: 'alpha', name: 'Alpha', members: [me] });
  const beta = h.fake.addProject({ slug: 'beta', name: 'Beta', members: [me] });
  const overdue = addStory(h.fake, alpha.id, 'overdue', { status_name: 'In progress', due_date: '2026-11-18', total_points: 4 });
  const small = addStory(h.fake, alpha.id, 'small', { status_name: 'Ready', due_date: '2026-11-20', total_points: 5 });
  const safe = addStory(h.fake, alpha.id, 'safe', { status_name: 'Ready', due_date: '2026-11-27', total_points: 2 });
  const big = addStory(h.fake, beta.id, 'big', { status_name: 'Ready', due_date: '2026-11-20', total_points: 10 });
  assert.ok(big.ref < small.ref, 'big is planned before small on their shared due date');

  const result = await h.taigent(['tickets', ...RANGE, '--json'], { env: ENV });

  assert.equal(result.code, 0, result.stderr);
  const report = result.json<TicketsJson>();
  assert.deepEqual(report.plan.days, [
    { date: '2026-11-19', hours: 8, entries: [{ ...id(overdue), hours: 4 }, { ...id(big, 'beta'), hours: 4 }] },
    { date: '2026-11-20', hours: 8, entries: [{ ...id(big, 'beta'), hours: 6 }, { ...id(small), hours: 2 }] },
    { date: '2026-11-23', hours: 5, entries: [{ ...id(small), hours: 3 }, { ...id(safe), hours: 2 }] },
  ]);
  const risk = (story: FakeUserStory) => {
    const { plannedFinishDay, atRisk, sharingTickets } = listed(report).find((ticket) => ticket.id === story.id)!;
    return { plannedFinishDay, atRisk, sharingTickets };
  };
  assert.deepEqual(risk(overdue), { plannedFinishDay: '2026-11-19', atRisk: true, sharingTickets: [id(big, 'beta')] });
  assert.deepEqual(risk(big), { plannedFinishDay: '2026-11-20', atRisk: false, sharingTickets: [id(overdue), id(small)] });
  assert.deepEqual(risk(small), { plannedFinishDay: '2026-11-23', atRisk: true, sharingTickets: [id(big, 'beta'), id(safe)] });
  assert.deepEqual(risk(safe), { plannedFinishDay: '2026-11-23', atRisk: false, sharingTickets: [id(small)] });
  assert.deepEqual(report.warnings.atRisk, [id(small), id(overdue)]);
  assert.deepEqual(report.warnings.overdue, [id(overdue)]);
  assert.deepEqual(report.warnings.lateStart, [id(big, 'beta')]);
  assert.deepEqual(report.replan, [
    {
      ...id(small),
      id: small.id,
      subject: 'small',
      dueDate: '2026-11-20',
      proposedDueDate: '2026-11-23',
      sharingTickets: [id(big, 'beta'), id(safe)],
      comment:
        'Dời hạn từ 20/11/2026 sang 23/11/2026: còn 5h việc, xếp 8h mỗi ngày làm việc theo thứ tự hạn thì xong ngày 23/11/2026.' +
        ` Trùng ngày với beta#${big.ref}, #${safe.ref}.`,
    },
    {
      ...id(overdue),
      id: overdue.id,
      subject: 'overdue',
      dueDate: '2026-11-18',
      proposedDueDate: '2026-11-19',
      sharingTickets: [id(big, 'beta')],
      comment:
        'Dời hạn từ 18/11/2026 sang 19/11/2026: đã quá hạn, còn 4h việc, xếp 8h mỗi ngày làm việc theo thứ tự hạn thì xong ngày 19/11/2026.' +
        ` Trùng ngày với beta#${big.ref}.`,
    },
  ]);
  assert.deepEqual(
    h.fake.requests.filter((r) => r.method !== 'GET' && r.path !== '/auth'),
    [],
    'the re-plan writes nothing',
  );

  const text = await h.taigent(['tickets', ...RANGE], { env: ENV });
  assert.equal(text.code, 0, text.stderr);
  const lines = text.stdout.trimEnd().split('\n');
  const from = (heading: string, count: number) => lines.slice(lines.indexOf(heading), lines.indexOf(heading) + count);
  assert.deepEqual(from('Plan from 2026-11-19, 8h per working day:', 4), [
    'Plan from 2026-11-19, 8h per working day:',
    `  2026-11-19 Thu  8h: alpha#${overdue.ref} 4h, beta#${big.ref} 4h`,
    `  2026-11-20 Fri  8h: beta#${big.ref} 6h, alpha#${small.ref} 2h`,
    `  2026-11-23 Mon  5h: alpha#${small.ref} 3h, alpha#${safe.ref} 2h`,
  ]);
  assert.deepEqual(from('Warnings:', 4), [
    'Warnings:',
    `  Overdue: alpha#${overdue.ref}`,
    `  Late start: beta#${big.ref}`,
    `  At risk: alpha#${small.ref} (shares its days with beta#${big.ref}, alpha#${safe.ref}), alpha#${overdue.ref} (shares its days with beta#${big.ref})`,
  ]);
  assert.deepEqual(from('Re-plan, written to Taiga only once approved:', 3), [
    'Re-plan, written to Taiga only once approved:',
    `  alpha#${small.ref} due 2026-11-20 -> 2026-11-23: ${report.replan[0]!.comment}`,
    `  alpha#${overdue.ref} due 2026-11-18 -> 2026-11-19: ${report.replan[1]!.comment}`,
  ]);
  assert.ok(lines.includes(`  #${small.ref}  Ready  On track  due 2026-11-20  not finished  5h (estimated from points)  remaining 5h, start by 2026-11-20, planned finish 2026-11-23 (at risk)  small`), text.stdout);
});

test('tickets --eod plans from the next working day, as the end-of-day reminder does, so a ticket due today is At risk with its re-plan', async (t) => {
  const h = await startHarness(t);
  const alpha = h.fake.addProject({ slug: 'alpha', name: 'Alpha', members: [h.fake.user.id] });
  const dueToday = addStory(h.fake, alpha.id, 'due today', { status_name: 'In progress', due_date: '2026-11-19', total_points: 3 });

  const eod = await h.taigent(['tickets', ...RANGE, '--eod', '--json'], { env: ENV });
  const plain = await h.taigent(['tickets', ...RANGE, '--json'], { env: ENV });
  const misuse = await h.taigent(['notify', 'day', '--eod', '--dry-run'], { env: ENV });

  assert.equal(eod.code, 0, eod.stderr);
  const report = eod.json<TicketsJson>();
  assert.deepEqual(report.plan, { start: '2026-11-20', days: [{ date: '2026-11-20', hours: 3, entries: [{ ...id(dueToday), hours: 3 }] }] });
  assert.deepEqual(report.warnings.atRisk, [id(dueToday)]);
  assert.deepEqual(report.replan, [
    {
      ...id(dueToday),
      id: dueToday.id,
      subject: 'due today',
      dueDate: '2026-11-19',
      proposedDueDate: '2026-11-20',
      sharingTickets: [],
      comment: 'Dời hạn từ 19/11/2026 sang 20/11/2026: còn 3h việc, xếp 8h mỗi ngày làm việc theo thứ tự hạn thì xong ngày 20/11/2026. Không trùng ngày với ticket nào.',
    },
  ]);
  assert.equal(plain.code, 0, plain.stderr);
  assert.equal(plain.json<TicketsJson>().plan.start, '2026-11-19');
  assert.deepEqual(plain.json<TicketsJson>().replan, [], 'before 17:00 today still holds its 3h');
  assert.equal(misuse.code, 2);
  assert.match(misuse.stderr, /--eod applies only to tickets/);
});
