// `taigent tickets`: the Period's tickets of the authenticated user (see GLOSSARY.md, "Reporting on your work"): in a
// Kanban project those due in the period (plus the Carried-over tickets when it holds today), in a Scrum project those
// in its sprints of the period; each with its progress group, Finishing day, Due status and Effort; the Plan of the
// Remaining work of every planned ticket on working days, with its warnings and Re-plan; and the Sprint work of the
// sprints in the period. Read-only. Days are calendar days in the local time zone (TZ); the client knows Taiga's field
// names.

import { addDays, localDay, localMinute, longDay, parseDay, weekdayName, weekdayOf } from './days.ts';
import { readHistories } from './metrics/history.ts';
import { ProjectNotFoundError } from './metrics/snapshot.ts';
import { historyStatusName } from './metrics/work.ts';
import type { TaigaAssignedStory, TaigaClient, TaigaCustomAttribute, TaigaHistoryEntry, TaigaHistoryStatus, TaigaMilestone, TaigaProjectDetail, TaigaProjectTask, TaigaStatus } from './taiga/client.ts';

/** An inclusive range of days: `from` and `to` as written (YYYY-MM-DD), `start`/`end` the instants bounding it. */
export interface DayRange {
  from: string;
  to: string;
  /** Local midnight starting `from`. */
  start: Date;
  /** Local midnight ending `to` (exclusive). */
  end: Date;
}

/**
 * The progress groups, in workflow order: the user story statuses of a Period's ticket, by their template names
 * (docs/taiga/conventions.md §7). Ready, In progress and Ready for test hold the planned tickets.
 */
export const PROGRESS_GROUPS = ['Ready', 'In progress', 'Ready for test', 'Done'] as const;
export type ProgressGroup = (typeof PROGRESS_GROUPS)[number];

/** The progress groups of a finished ticket: the developer's part is done. */
const FINISHED: Record<string, true> = { 'Ready for test': true, Done: true };

export const DUE_STATUSES = ['On time', 'Late', 'Overdue', 'Due today', 'On track', 'No due date'] as const;
export type DueStatus = (typeof DUE_STATUSES)[number];

/** One ticket of the period. */
export interface Ticket {
  id: number;
  ref: number;
  subject: string;
  /** Status name, as Taiga names it. */
  status: string;
  /** The progress group: the ticket's status. */
  progress: ProgressGroup;
  /** In Ready for test or Done. */
  isFinished: boolean;
  project: { id: number; slug: string; name: string };
  /** The id of its sprint (milestone), null in no sprint: in `sprints` when it is a sprint of the period. */
  sprint: number | null;
  /** Username of every assignee; the user id when it matches no project member. */
  assignees: (string | number)[];
  /** YYYY-MM-DD, or null. */
  dueDate: string | null;
  /**
   * When a Done ticket moved to Done (ISO 8601): its last status change into Done in its history, else Taiga's closing
   * instant (`finish_date`); null when it is not Done or neither tells it.
   */
  closedAt: string | null;
  /** The instant of its Finishing day (ISO 8601); null when not finished, or when neither history nor closing tells it. */
  finishedAt: string | null;
  /** Null only for a finished ticket with a due date but no known finishing day: it cannot be compared. */
  dueStatus: DueStatus | null;
  /**
   * The **Late reason** of a Late ticket (`lateReasonOf`): the latest comment saved with its finishing move or a later
   * move into Ready for test or Done, or added by that move's user within REASON_WINDOW_MS after it; null when there is
   * none, or the ticket is not Late.
   */
  lateReason: string | null;
  /** Hours: `spentTime` when known (0 included), else `estimate`, else null. */
  effort: number | null;
  effortSource: EffortSource | null;
  /** `total_points` (1 point = 1 hour), or null. */
  points: number | null;
  /**
   * Hours spent: the story's "Spent Time" value, else the sum of the "Spent Time" of its tasks (those that have one);
   * null when neither is known (empty, not a number, or the project has no such attribute).
   */
  spentTime: number | null;
  /** Where `spentTime` comes from: the story's own attribute, or its tasks'. */
  spentSource: 'story' | 'tasks' | null;
  /**
   * Hours estimated: `points`, else the story's "Estimate" value, else the sum of the "Estimate" of its tasks (those
   * that have one); null when none is known.
   */
  estimate: number | null;
  /** Where `estimate` comes from: the story's points, its "Estimate" attribute, or its tasks' "Estimate". */
  estimateSource: 'points' | 'estimate' | 'tasks' | null;
  /** Hours: max(0, estimate − Spent Time) of a ticket not finished; null when finished or without an estimate. */
  remainingWork: number | null;
  /** The working day it must start to finish by its due date (remaining work counted back, 8h a day); null out of the plan. */
  latestStartDay: string | null;
  /** The working day the plan places its last hour (the planning start day for no remaining work); null out of the plan. */
  plannedFinishDay: string | null;
  /** In the plan and `plannedFinishDay` after its due date. */
  atRisk: boolean;
  /** The other tickets the plan places on any of its days, in plan order. */
  sharingTickets: TicketId[];
}

/**
 * Where an effort comes from: hours spent (`spentTime`, the story's or its tasks'), or an estimate: the story's points,
 * or an "Estimate" attribute (the story's or its tasks').
 */
export type EffortSource = 'spent' | 'points' | 'estimate';

/** The `--json` output of `taigent tickets`. */
export interface TicketsReport {
  user: { id: number; username: string };
  /** The `--project` slug, or null for every project the user sees (or those `projectName` keeps). */
  project: string | null;
  /** The `--project-name` text: only projects whose name contains it (any case) count; null without it. */
  projectName: string | null;
  /** The days of the period: `--from`/`--to`, or with `--project` and `--sprint`, the chosen sprint's days. */
  range: { from: string; to: string; start: string; end: string };
  /** The `--sprint` choice (`current` or a sprint name), or null without it. */
  sprint: string | null;
  /** With `--sprint`: the sprint chosen in each project in scope run in sprints that has one, by project slug. */
  selectedSprints: SelectedSprint[];
  /** The local day of "now" that due dates are compared with (YYYY-MM-DD). */
  today: string;
  /** "Now" (ISO 8601): `TAIGENT_NOW` when set, else the system clock. */
  generatedAt: string;
  /**
   * The Period's tickets: in a project with a sprint chosen, the stories of that sprint; else in a Scrum project, the
   * stories of its sprints overlapping the period; else those due in the period, plus the Carried-over tickets when the
   * period holds today (due before it and not finished). By progress group in workflow order; not finished ones by due
   * date (none last), finished ones by `finishedAt` (none last); then by ref.
   */
  tickets: Ticket[];
  /**
   * The tickets the plan and the warnings name, or the user may move, that are not Period's tickets, in the same order:
   * the planned tickets (Ready, In progress, Ready for test) outside the period, and the tickets finished in the period
   * without a due date.
   */
  outsidePeriod: Ticket[];
  /** Every day of the range: the Period's tickets whose finishing day it is and the sum of their effort (hours). */
  days: { date: string; finished: number; effort: number }[];
  /** Totals of the Period's tickets. */
  summary: TicketsSummary;
  /** The remaining work of every planned ticket not finished, in or outside the period. */
  plan: Plan;
  /**
   * The sprints of the period you take part in, by project slug then first day: with `--sprint`, only the chosen
   * sprints. The sprints of a project whose Backlog module is off are left out.
   */
  sprints: SprintWork[];
  /** Each list in the order of `tickets`, then of `outsidePeriod`. */
  warnings: {
    /** A Period's ticket not finished, due date passed. */
    overdue: TicketId[];
    /** Not finished and no due date (out of the plan), or finished in the period without one. */
    noDueDate: TicketId[];
    /** Not finished, no estimate (neither points nor Estimate): out of the plan. */
    noEstimate: TicketId[];
    /** In Ready while today is on or after its latest start day. */
    lateStart: TicketId[];
    atRisk: TicketId[];
    /** A Period's ticket Late, without a Late reason. */
    lateWithoutReason: TicketId[];
    /** A Period's ticket of a sprint, due before the sprint's first day or after its last. */
    dueOutsideSprint: TicketId[];
  };
  /** One entry per At risk ticket, in the order of `atRisk`. */
  replan: ReplanEntry[];
  /** With `--new`: the new work planned with the tickets, its suggested due dates, and what it would move; else null. */
  newWork: NewWork | null;
  /** About the Period's tickets. */
  notes: {
    /** Runs of 3 or more tickets, each closed at most 60 seconds after the previous one, by closing time. */
    bulkCloses: { count: number; first: string; last: string; tickets: TicketId[] }[];
    /** Tickets with neither Spent Time nor an estimate. */
    missingEffort: TicketId[];
  };
}

/** The remaining work of the tickets not finished that have a due date and points, laid on working days. */
export interface Plan {
  /** The first working day: today before 17:00 on a working day, else the next working day. */
  start: string;
  /** Every working day from `start` until all remaining work is placed; `hours` is the day's total, never above 8. */
  days: { date: string; hours: number; entries: (TicketId & { hours: number })[] }[];
}

/**
 * New work to plan with the tickets (`taigent tickets --new KEY=HOURS[@YYYY-MM-DD]`): a story or task about to be
 * created and assigned to you, its estimate in hours and, when chosen, its due date.
 */
export interface NewWorkRequest {
  key: string;
  hours: number;
  dueDate: string | null;
}

/** One item of new work, planned with the tickets before the tickets due the same day. */
export interface NewWorkItem {
  key: string;
  hours: number;
  /** The due date given with `--new`, or null. */
  dueDate: string | null;
  /** The earliest working day from the plan's start it can be due, finished in time, without putting at risk a ticket (or earlier new work) that was not. */
  suggestedDueDate: string;
  /** Planned with its due date (the given one, else the suggested one): the day its last hour lands, and whether that is after the due date. */
  plannedFinishDay: string;
  atRisk: boolean;
  /** Tickets not finished that are due the same day. */
  sameDueDate: TicketId[];
  /** Tickets the plan places on any of its days, in plan order. */
  sharingTickets: TicketId[];
}

/** The `newWork` of `taigent tickets --new`. */
export interface NewWork {
  items: NewWorkItem[];
  /** The plan with the new work at its due dates: an entry names a ticket (`ref`, `project`) or new work (`key`). */
  plan: { start: string; days: { date: string; hours: number; entries: ((TicketId | { key: string }) & { hours: number })[] }[] };
  /** The tickets the new work puts at risk (not At risk without it), with their proposed due date and drafted comment. */
  replan: ReplanEntry[];
}

const NEW_WORK = /^([A-Z0-9]+(?:-[A-Z0-9]+)*)=(\d+(?:\.\d+)?)(?:@(\d{4}-\d{2}-\d{2}))?$/;

/** `KEY=HOURS` or `KEY=HOURS@YYYY-MM-DD` as a NewWorkRequest; undefined when malformed, the hours not above 0 or the day no calendar day. */
export function parseNewWork(value: string): NewWorkRequest | undefined {
  const match = NEW_WORK.exec(value);
  if (!match || Number(match[2]) <= 0 || (match[3] !== undefined && !parseDay(match[3]))) return undefined;
  return { key: match[1]!, hours: Number(match[2]), dueDate: match[3] ?? null };
}

/**
 * A sprint of the period (one whose days overlap the range) in a project in scope, with the stories you take part in:
 * assigned to the story or to one of its tasks.
 */
export interface SprintWork {
  project: { id: number; slug: string; name: string };
  id: number;
  name: string;
  /** First and last day, YYYY-MM-DD. */
  start: string;
  finish: string;
  closed: boolean;
  /** The whole sprint: its stories and tasks (those of its stories and those without a story), and how many are closed. */
  totals: { stories: number; storiesClosed: number; tasks: number; tasksClosed: number };
  /**
   * Your tasks in the sprint, how many are closed, and how many Taiga closed in the period; the sums of their "Spent
   * Time" and "Estimate" (hours, null when none has one), and the Spent Time of those closed in the period.
   */
  yourTasks: { total: number; closed: number; closedInPeriod: number; spentTime: number | null; estimate: number | null; spentInPeriod: number | null };
  /** The sprint's stories you take part in, by ref, each with every one of its tasks. */
  stories: SprintStory[];
  /** Your tasks in the sprint that belong to no story, by ref. */
  tasksWithoutStory: SprintTask[];
}

/** A story of a sprint you take part in. */
export interface SprintStory {
  id: number;
  ref: number;
  subject: string;
  status: string;
  isClosed: boolean;
  /** Username of every assignee; the user id when it matches no project member. */
  assignees: (string | number)[];
  /** Assigned to you: then it is one of `tickets` too when its sprint is one of the period's. */
  yours: boolean;
  /** Everyone working on it, each once: its assignees, then the assignees of its tasks. */
  people: (string | number)[];
  /** Every task of the story, yours and other people's, by ref. */
  tasks: SprintTask[];
}

/** A task of a sprint. */
export interface SprintTask {
  id: number;
  ref: number;
  subject: string;
  status: string;
  isClosed: boolean;
  /** Username of its assignee; the user id when it matches no project member; null when unassigned. */
  assignee: string | number | null;
  yours: boolean;
  /** When Taiga closed it (`finished_date`, ISO 8601), null while open. */
  closedAt: string | null;
  closedInPeriod: boolean;
  /** Its "Spent Time" and "Estimate" in hours; null when empty, not a number, or the project has no such attribute. */
  spentTime: number | null;
  estimate: number | null;
}

/** Which projects count: one (`--project`), those whose name contains a text (`--project-name`), else every one. */
export interface TicketsScope {
  project?: { id: number; slug: string; name: string };
  projectName?: string;
}

/**
 * How a project is run: in sprints (a **Scrum project**: its Backlog module is on and a sprint of it runs, is to come, or
 * finished at most SPRINT_GAP_DAYS ago) or on a Kanban board (a **Kanban project**: any other, such as one whose sprints
 * all finished long ago). Taiga's module flags alone cannot tell: projects run on a board often keep the Backlog on.
 */
export type WorkMethod = 'scrum' | 'kanban';

/** Days a sprint counts after its last day, so a Scrum project stays one between two sprints. */
const SPRINT_GAP_DAYS = 7;

/** `--sprint current`: in each project run in sprints, its **Current sprint**: the latest one that has started by today. */
export const CURRENT_SPRINT = 'current';

/** The sprint `--sprint` chose in a project. */
export interface SelectedSprint {
  project: { id: number; slug: string; name: string };
  id: number;
  name: string;
  /** First and last day, YYYY-MM-DD. */
  start: string;
  finish: string;
  closed: boolean;
}

/** `--project --sprint` found no sprint: the project is run on a Kanban board, or has no such sprint. */
export class SprintNotFoundError extends Error {}

/**
 * The Current sprint of `sprints` on `today`: the one with the latest first day on or before today, an open one before
 * a closed one on the same first day, then the newest; undefined when none has started. Between two sprints it is the
 * one that just finished.
 */
export function currentSprintOf<T extends Pick<TaigaMilestone, 'id' | 'start' | 'closed'>>(sprints: readonly T[], today: string): T | undefined {
  return sprints.filter((sprint) => sprint.start <= today).sort((a, b) => b.start.localeCompare(a.start) || Number(a.closed) - Number(b.closed) || b.id - a.id)[0];
}

/** A proposed new due date for an At risk ticket, for `taigent due --project <project> <ref> <proposedDueDate> <comment>`. */
export interface ReplanEntry extends TicketId {
  id: number;
  subject: string;
  dueDate: string;
  /** Its `plannedFinishDay`. */
  proposedDueDate: string;
  sharingTickets: TicketId[];
  /** The drafted comment: the reason and the tickets sharing its days. */
  comment: string;
}

/** How notes name a ticket: its ref and its project's slug. */
export interface TicketId {
  ref: number;
  project: string;
}

const ticketId = (ticket: Ticket): TicketId => ({ ref: ticket.ref, project: ticket.project.slug });

/** How text names a ticket: `#12` when it belongs to project `home`, else `alpha#12` (always so without `home`). */
export const ticketLabel = ({ ref, project }: TicketId, home: string | null = null): string => (project === home ? `#${ref}` : `${project}#${ref}`);

/** Whether `ticket` is the one `id` names. */
export const isTicket = (ticket: Ticket, id: TicketId): boolean => ticket.ref === id.ref && ticket.project.slug === id.project;

/** Totals of `tickets`. */
export interface TicketsSummary {
  tickets: number;
  byProgress: Record<ProgressGroup, number>;
  /** `withoutFinishingDay`: finished tickets with a due date but no known finishing day, which have no due status. */
  finished: { total: number; byDueStatus: Record<'On time' | 'Late' | 'No due date', number>; withoutFinishingDay: number };
  notFinished: { total: number; byDueStatus: Record<'Overdue' | 'Due today' | 'On track' | 'No due date', number> };
  /** Hours in total, and the hours and tickets of each effort source. */
  effort: { hours: number; spent: { hours: number; tickets: number }; points: { hours: number; tickets: number }; estimate: { hours: number; tickets: number } };
  /** Most tickets first, then by slug; each with how it is run. */
  projects: { slug: string; name: string; tickets: number; method: WorkMethod }[];
}

/** The range from `from` to `to` inclusive; both must be calendar days (`parseDay`), `from` not after `to`. */
export function dayRange(from: string, to: string): DayRange {
  const start = parseDay(from)!;
  const last = parseDay(to)!;
  return { from, to, start, end: new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1) };
}

/** Whether the instant falls in the range. */
const inRange = (instant: string | null, range: DayRange): boolean => instant !== null && new Date(instant) >= range.start && new Date(instant) < range.end;

/** The days of a sprint: its stories are a project's Period's tickets. */
type SprintDays = Pick<TaigaMilestone, 'start' | 'finish'>;

/**
 * Whether a Done story may be a Period's ticket, or one finished in `range` without a due date, before its history
 * tells its finishing day: in a project going by `sprints`, one of those sprints; else one due in the range, or one
 * without a due date saved since the range's start, as one finishing in it must be (its closing instant may be older
 * than its last move to Done, TaigaAssignedStory.closedAt).
 */
function mayBelong(story: TaigaAssignedStory, range: DayRange, sprints: Map<number, SprintDays> | null): boolean {
  if (sprints !== null) return story.milestone !== null && sprints.has(story.milestone);
  if (story.dueDate !== null) return story.dueDate >= range.from && story.dueDate <= range.to;
  const since = (instant: string | null) => instant !== null && new Date(instant) >= range.start;
  return since(story.closedAt) || since(story.modifiedAt);
}

/**
 * Whether a story is a Period's ticket of `range`: in a project going by `sprints`, one of those sprints, whatever its
 * due date; else one due in the range, or a Carried-over ticket (due before it and not finished) when the range
 * `carries` them. A ticket due before the range and finished belongs to the period of its due date only.
 */
function isPeriodTicket(story: TaigaAssignedStory, isFinished: boolean, range: DayRange, sprints: Map<number, SprintDays> | null, carries: boolean): boolean {
  if (sprints !== null) return story.milestone !== null && sprints.has(story.milestone);
  if (story.dueDate === null) return false;
  if (story.dueDate >= range.from) return story.dueDate <= range.to;
  return carries && !isFinished;
}

/** How long after a move a comment by the one who made it still gives its reason: one written right after dragging the card on the board. */
const REASON_WINDOW_MS = 10 * 60_000;

/** The comment saved with `move`, else the first comment its user added within REASON_WINDOW_MS after it, else null. */
function reasonOf(move: TaigaHistoryEntry, history: TaigaHistoryEntry[]): string | null {
  if (move.comment !== null || move.user === null) return move.comment;
  const at = Date.parse(move.at);
  const later = history.find((entry) => entry !== move && entry.comment !== null && entry.user === move.user && Date.parse(entry.at) >= at && Date.parse(entry.at) - at <= REASON_WINDOW_MS);
  return later?.comment ?? null;
}

/**
 * The **Late reason** of a finished ticket: the latest reason (`reasonOf`) given with its finishing move or with a
 * later move into Ready for test or Done (such as Ready for test → Done, or a Done → Ready for test → Done round), so
 * the reason written last wins; null when none has one. `intoFinished` tells a move into Ready for test or Done.
 */
function lateReasonOf(finishingMove: TaigaHistoryEntry, history: TaigaHistoryEntry[], intoFinished: (entry: TaigaHistoryEntry) => boolean): string | null {
  const moves = history.slice(history.indexOf(finishingMove) + 1).filter(intoFinished);
  for (const move of [finishingMove, ...moves].reverse()) {
    const reason = reasonOf(move, history);
    if (reason !== null) return reason;
  }
  return null;
}

/** Due status by calendar day: a finished ticket's finishing day, or a ticket not finished `today`, against its due date. */
function dueStatusOf(dueDate: string | null, isFinished: boolean, finishedAt: string | null, today: string): DueStatus | null {
  if (dueDate === null) return 'No due date';
  if (isFinished) {
    if (finishedAt === null) return null;
    return localDay(new Date(finishedAt)) <= dueDate ? 'On time' : 'Late';
  }
  if (dueDate < today) return 'Overdue';
  return dueDate === today ? 'Due today' : 'On track';
}

/** The Spent Time and Estimate of a story or task, in hours. */
interface Hours {
  spentTime: number | null;
  estimate: number | null;
}

/** The ids of a project's "Spent Time" and "Estimate" attributes of one item type, when it has them. */
interface HourAttributes {
  spent: number | undefined;
  estimate: number | undefined;
}

/** The id of the attribute named `name` (lower case; matched trimmed, in any case): the ids differ from project to project. */
export const attributeIdOf = (attributes: readonly TaigaCustomAttribute[] | undefined, name: string) => attributes?.find((attribute) => attribute.name.trim().toLowerCase() === name)?.id;

/** The number held by attribute `id` in `values`, or null (no attribute, empty, or not a number). */
export function hoursOf(values: Record<string, unknown>, id: number | undefined): number | null {
  const value = id === undefined ? undefined : values[String(id)];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** The sum of the known hours, rounded to hundredths; null when none is known. */
function sumKnown(hours: (number | null)[]): number | null {
  const known = hours.filter((value): value is number => value !== null);
  return known.length === 0 ? null : Math.round(known.reduce((sum, value) => sum + value, 0) * 100) / 100;
}

/** The Spent Time and Estimate of a story or task; reads its values only when its project has either attribute. */
async function readHours(client: TaigaClient, type: 'story' | 'task', id: number, attributes: Promise<HourAttributes>): Promise<Hours> {
  const { spent, estimate } = await attributes;
  if (spent === undefined && estimate === undefined) return { spentTime: null, estimate: null };
  const { values } = await client.getAttributeValues(type, id);
  return { spentTime: hoursOf(values, spent), estimate: hoursOf(values, estimate) };
}

type Work = Pick<Ticket, 'effort' | 'effortSource' | 'spentTime' | 'spentSource' | 'estimate' | 'estimateSource' | 'remainingWork'>;

/**
 * The work of a ticket: hours spent from the story's Spent Time, else its tasks'; the estimate from its points, else
 * its Estimate, else its tasks'; the effort, spent hours before any estimate; and the remaining work when not finished.
 */
function workOf(points: number | null, own: Hours, tasks: Hours[], isFinished: boolean): Work {
  const tasksSpent = sumKnown(tasks.map((task) => task.spentTime));
  const tasksEstimate = sumKnown(tasks.map((task) => task.estimate));
  const spentTime = own.spentTime ?? tasksSpent;
  const spentSource = own.spentTime !== null ? 'story' : tasksSpent !== null ? 'tasks' : null;
  const [estimate, estimateSource] =
    points !== null ? [points, 'points' as const] : own.estimate !== null ? [own.estimate, 'estimate' as const] : tasksEstimate !== null ? [tasksEstimate, 'tasks' as const] : [null, null];
  const effortSource = spentTime !== null ? 'spent' : estimateSource === null ? null : estimateSource === 'points' ? 'points' : 'estimate';
  const remainingWork = isFinished || estimate === null ? null : Math.max(0, toHundredths(estimate - (spentTime ?? 0))) / 100;
  return { effort: spentTime ?? estimate, effortSource, spentTime, spentSource, estimate, estimateSource, remainingWork };
}

/** Ascending, null last. */
function compareNullable<T>(a: T | null, b: T | null, compare: (a: T, b: T) => number): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  return compare(a, b);
}

function compareTickets(a: Ticket, b: Ticket): number {
  const byGroup = PROGRESS_GROUPS.indexOf(a.progress) - PROGRESS_GROUPS.indexOf(b.progress);
  if (byGroup !== 0) return byGroup;
  const byDay = a.isFinished
    ? compareNullable(a.finishedAt, b.finishedAt, (x, y) => Date.parse(x) - Date.parse(y))
    : compareNullable(a.dueDate, b.dueDate, (x, y) => x.localeCompare(y));
  return byDay || a.ref - b.ref;
}

/** Sum of efforts in hours, rounded to hundredths so float noise never shows. */
function sumHours(tickets: Ticket[]): number {
  return Math.round(tickets.reduce((sum, ticket) => sum + (ticket.effort ?? 0), 0) * 100) / 100;
}

/** Every day from `range.from` to `range.to`, with the tickets finished on it. */
function daysOf(tickets: Ticket[], range: DayRange): TicketsReport['days'] {
  const finishedByDay = Map.groupBy(
    tickets.filter((ticket) => ticket.finishedAt !== null),
    (ticket) => localDay(new Date(ticket.finishedAt!)),
  );
  const days: TicketsReport['days'] = [];
  for (let day = range.start; day < range.end; day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)) {
    const finished = finishedByDay.get(localDay(day)) ?? [];
    days.push({ date: localDay(day), finished: finished.length, effort: sumHours(finished) });
  }
  return days;
}

function summarize(tickets: Ticket[], methods: Map<number, WorkMethod>): TicketsSummary {
  const finished = tickets.filter((ticket) => ticket.isFinished);
  const notFinished = tickets.filter((ticket) => !ticket.isFinished);
  const count = <S extends string>(group: Ticket[], statuses: readonly S[]) =>
    Object.fromEntries(statuses.map((status) => [status, group.filter((ticket) => ticket.dueStatus === status).length])) as Record<S, number>;
  const bySource = (source: EffortSource) => {
    const group = tickets.filter((ticket) => ticket.effortSource === source);
    return { hours: sumHours(group), tickets: group.length };
  };
  const byProject = Map.groupBy(tickets, (ticket) => ticket.project.slug);
  return {
    tickets: tickets.length,
    byProgress: Object.fromEntries(PROGRESS_GROUPS.map((group) => [group, tickets.filter((ticket) => ticket.progress === group).length])) as Record<ProgressGroup, number>,
    finished: {
      total: finished.length,
      byDueStatus: count(finished, ['On time', 'Late', 'No due date']),
      withoutFinishingDay: finished.filter((ticket) => ticket.dueStatus === null).length,
    },
    notFinished: { total: notFinished.length, byDueStatus: count(notFinished, ['Overdue', 'Due today', 'On track', 'No due date']) },
    effort: { hours: sumHours(tickets), spent: bySource('spent'), points: bySource('points'), estimate: bySource('estimate') },
    projects: [...byProject]
      .map(([slug, group]) => ({ slug, name: group[0]!.project.name, tickets: group.length, method: methods.get(group[0]!.project.id)! }))
      .sort((a, b) => b.tickets - a.tickets || a.slug.localeCompare(b.slug)),
  };
}

const BULK_GAP_MS = 60_000;
const BULK_MIN = 3;

/** Runs of tickets, by closing time, each closed at most `BULK_GAP_MS` after the previous one; only runs of `BULK_MIN` or more. */
function bulkCloses(tickets: Ticket[]): TicketsReport['notes']['bulkCloses'] {
  const closed = tickets.filter((ticket) => ticket.closedAt !== null).sort((a, b) => Date.parse(a.closedAt!) - Date.parse(b.closedAt!));
  const runs: Ticket[][] = [];
  for (const ticket of closed) {
    const run = runs.at(-1);
    if (run && Date.parse(ticket.closedAt!) - Date.parse(run.at(-1)!.closedAt!) <= BULK_GAP_MS) run.push(ticket);
    else runs.push([ticket]);
  }
  return runs
    .filter((run) => run.length >= BULK_MIN)
    .map((run) => ({
      count: run.length,
      first: run[0]!.closedAt!,
      last: run.at(-1)!.closedAt!,
      tickets: run.map(ticketId),
    }));
}

/** Hours a working day holds, in hundredths of an hour (the planner counts hundredths so float noise never adds up). */
const DAY_CAPACITY = 800;
/** `8h`: DAY_CAPACITY as text. */
const DAY_HOURS = `${DAY_CAPACITY / 100}h`;
/** The local hour a working day ends. */
const DAY_END_HOUR = 17;

const toHundredths = (hours: number) => Math.round(hours * 100);
const isWorkingDay = (day: string) => ![0, 6].includes(weekdayOf(day));

/** The first working day after `day`. */
function nextWorkingDay(day: string): string {
  let next = addDays(day, 1);
  while (!isWorkingDay(next)) next = addDays(next, 1);
  return next;
}

/**
 * Today when `now` is before 17:00 on a working day, else the next working day; with `endOfDay`, the next working day
 * whatever the hour, as after 17:00 (the end-of-day reminder's plan).
 */
function planStart(now: Date, endOfDay: boolean): string {
  const today = localDay(now);
  return !endOfDay && isWorkingDay(today) && now.getHours() < DAY_END_HOUR ? today : nextWorkingDay(today);
}

/** Counts `remainingWork` back from the due date (its last working day on or before it), 8 hours per working day. */
function latestStartDayOf(remainingWork: number, dueDate: string): string {
  let day = dueDate;
  while (!isWorkingDay(day)) day = addDays(day, -1);
  for (let days = Math.max(1, Math.ceil(toHundredths(remainingWork) / DAY_CAPACITY)); days > 1; days--) {
    do day = addDays(day, -1);
    while (!isWorkingDay(day));
  }
  return day;
}

/** Plan order: due date, In progress before Ready on the same date, then ref. */
function comparePlanned(a: Ticket, b: Ticket): number {
  const byDue = a.dueDate!.localeCompare(b.dueDate!);
  const byProgress = (ticket: Ticket) => (ticket.progress === 'In progress' ? 0 : 1);
  return byDue || byProgress(a) - byProgress(b) || a.ref - b.ref;
}

/** What the plan lays out: the remaining work (hundredths) and due date of a ticket or of new work, and its outcome. */
interface PlanSlot {
  hundredths: number;
  dueDate: string;
  plannedFinishDay: string;
  atRisk: boolean;
}

/** The working days a plan fills, each with the slots placed on it and their hundredths of hours, in plan order. */
type PlanDays<T> = { date: string; entries: { slot: T; hundredths: number }[] }[];

/**
 * Lays `slots`, in plan order, on working days from `start`, filling each day forward up to 8 hours and splitting a
 * slot across days, and sets each slot's planned finishing day and At risk flag.
 */
function layOut<T extends PlanSlot>(slots: T[], start: string): PlanDays<T> {
  const days: PlanDays<T> = [];
  let free = DAY_CAPACITY;
  for (const slot of slots) {
    let left = slot.hundredths;
    slot.plannedFinishDay = start;
    while (left > 0) {
      if (days.length === 0 || free === 0) {
        days.push({ date: days.length === 0 ? start : nextWorkingDay(days.at(-1)!.date), entries: [] });
        free = DAY_CAPACITY;
      }
      const day = days.at(-1)!;
      const hundredths = Math.min(left, free);
      day.entries.push({ slot, hundredths });
      left -= hundredths;
      free -= hundredths;
      slot.plannedFinishDay = day.date;
    }
    slot.atRisk = slot.plannedFinishDay > slot.dueDate;
  }
  return days;
}

/** The other slots placed on any day of `slot`, in the order of `slots`. */
function sharingOf<T extends PlanSlot>(slot: T, slots: T[], days: PlanDays<T>): T[] {
  const sharing = new Set<T>();
  for (const { entries } of days.filter(({ entries }) => entries.some((entry) => entry.slot === slot))) {
    for (const entry of entries) if (entry.slot !== slot) sharing.add(entry.slot);
  }
  return slots.filter((other) => sharing.has(other));
}

/** A ticket of the plan as a slot. */
type TicketSlot = PlanSlot & { ticket: Ticket };

const ticketSlots = (tickets: Ticket[], start: string): TicketSlot[] =>
  tickets
    .filter((ticket) => ticket.remainingWork !== null && ticket.dueDate !== null)
    .sort(comparePlanned)
    .map((ticket) => ({ ticket, hundredths: toHundredths(ticket.remainingWork!), dueDate: ticket.dueDate!, plannedFinishDay: start, atRisk: false }));

/**
 * Lays the remaining work of the tickets in the plan on working days from `start`, filling each day forward and
 * splitting a ticket across days, and sets each ticket's planned finishing day, At risk flag and sharing tickets.
 */
function planTickets(tickets: Ticket[], start: string): Plan {
  const slots = ticketSlots(tickets, start);
  const days = layOut(slots, start);
  for (const slot of slots) {
    Object.assign(slot.ticket, { plannedFinishDay: slot.plannedFinishDay, atRisk: slot.atRisk });
    slot.ticket.sharingTickets = sharingOf(slot, slots, days).map((other) => ticketId(other.ticket));
  }
  return {
    start,
    days: days.map(({ date, entries }) => ({
      date,
      hours: entries.reduce((sum, entry) => sum + entry.hundredths, 0) / 100,
      entries: entries.map(({ slot, hundredths }) => ({ ...ticketId(slot.ticket), hours: hundredths / 100 })),
    })),
  };
}

/** New work as a slot; `order` is its place among the requests. */
type NewSlot = PlanSlot & { request: NewWorkRequest; order: number };

/** Plan order with new work: due date, new work before the tickets due the same day (in request order), then as `comparePlanned`. */
function compareSlots(a: TicketSlot | NewSlot, b: TicketSlot | NewSlot): number {
  const rank = (slot: TicketSlot | NewSlot) => ('request' in slot ? 0 : slot.ticket.progress === 'In progress' ? 1 : 2);
  const tie = (slot: TicketSlot | NewSlot) => ('request' in slot ? slot.order : slot.ticket.ref);
  return a.dueDate.localeCompare(b.dueDate) || rank(a) - rank(b) || tie(a) - tie(b);
}

/**
 * Plans `requests` with the tickets (already planned by `planTickets`), in request order: new work without a due date
 * takes its suggested one, the earliest working day from `start` on which it is finished in time without putting at
 * risk a ticket or earlier new work that was not; new work with a due date keeps it, ahead of the tickets due that day.
 * The tickets it then puts at risk get a re-plan entry naming it.
 */
function planNewWork(tickets: Ticket[], requests: NewWorkRequest[], start: string, today: string): NewWork {
  const slots: (TicketSlot | NewSlot)[] = ticketSlots(tickets, start);
  const suggested = new Map<NewSlot, string>();
  for (const [order, request] of requests.entries()) {
    const slot: NewSlot = { request, order, hundredths: toHundredths(request.hours), dueDate: start, plannedFinishDay: start, atRisk: false };
    layOut(slots.sort(compareSlots), start);
    const atRiskBefore = new Set(slots.filter((other) => other.atRisk));
    const trial = [...slots, slot];
    // Due far enough, the new work comes last and moves nothing: the search always ends.
    for (;;) {
      layOut(trial.sort(compareSlots), start);
      if (!slot.atRisk && slots.every((other) => !other.atRisk || atRiskBefore.has(other))) break;
      slot.dueDate = nextWorkingDay(slot.dueDate);
    }
    suggested.set(slot, slot.dueDate);
    slot.dueDate = request.dueDate ?? slot.dueDate;
    slots.push(slot);
  }
  const days = layOut(slots.sort(compareSlots), start);
  const isTicketSlot = (slot: TicketSlot | NewSlot): slot is TicketSlot => 'ticket' in slot;
  const sharingTickets = (slot: TicketSlot | NewSlot) => sharingOf(slot, slots, days).filter(isTicketSlot).map((other) => ticketId(other.ticket));
  const newSlots = slots.filter((slot): slot is NewSlot => !isTicketSlot(slot)).sort((a, b) => a.order - b.order);
  return {
    items: newSlots.map((slot) => ({
      key: slot.request.key,
      hours: slot.request.hours,
      dueDate: slot.request.dueDate,
      suggestedDueDate: suggested.get(slot)!,
      plannedFinishDay: slot.plannedFinishDay,
      atRisk: slot.atRisk,
      sameDueDate: tickets.filter((ticket) => !ticket.isFinished && ticket.dueDate === slot.dueDate).map(ticketId),
      sharingTickets: sharingTickets(slot),
    })),
    plan: {
      start,
      days: days.map(({ date, entries }) => ({
        date,
        hours: entries.reduce((sum, entry) => sum + entry.hundredths, 0) / 100,
        entries: entries.map(({ slot, hundredths }) => ({ ...(isTicketSlot(slot) ? ticketId(slot.ticket) : { key: slot.request.key }), hours: hundredths / 100 })),
      })),
    },
    replan: tickets.flatMap((ticket) => {
      const slot = slots.find((candidate): candidate is TicketSlot => isTicketSlot(candidate) && candidate.ticket === ticket);
      if (!slot?.atRisk || ticket.atRisk) return [];
      const newKeys = sharingOf(slot, slots, days).flatMap((other) => (isTicketSlot(other) ? [] : [other.request.key]));
      return [replanOf(ticket, today, { proposedDueDate: slot.plannedFinishDay, sharingTickets: sharingTickets(slot), newKeys })];
    }),
  };
}

/**
 * The re-plan entry of an At risk ticket, with a comment in Vietnamese (the team's language, written to Taiga) naming
 * why its due date moves and the tickets sharing its days: `#12` for a ticket of its project, `alpha#12` for one of
 * another project, and the key of new work about to be created. `planned` overrides the ticket's own plan (the plan
 * with new work).
 */
function replanOf(
  ticket: Ticket,
  today: string,
  planned: { proposedDueDate: string; sharingTickets: TicketId[]; newKeys: string[] } = { proposedDueDate: ticket.plannedFinishDay!, sharingTickets: ticket.sharingTickets, newKeys: [] },
): ReplanEntry {
  const dueDate = ticket.dueDate!;
  const { proposedDueDate } = planned;
  const passed = dueDate < today ? 'đã quá hạn, ' : '';
  const reason = `${passed}còn ${ticket.remainingWork}h việc, xếp ${DAY_HOURS} mỗi ngày làm việc theo thứ tự hạn thì xong ngày ${longDay(proposedDueDate)}`;
  const refs = [...planned.sharingTickets.map((id) => ticketLabel(id, ticket.project.slug)), ...planned.newKeys.map((key) => `${key} (sắp tạo)`)];
  const sharing = refs.length === 0 ? 'Không trùng ngày với ticket nào.' : `Trùng ngày với ${refs.join(', ')}.`;
  return {
    ...ticketId(ticket),
    id: ticket.id,
    subject: ticket.subject,
    dueDate,
    proposedDueDate,
    sharingTickets: planned.sharingTickets,
    comment: `Dời hạn từ ${longDay(dueDate)} sang ${longDay(proposedDueDate)}: ${reason}. ${sharing}`,
  };
}

/**
 * Reads shared by tickets and sprints, each made once: a project's members, tasks, sprints and whether its Backlog
 * module is on, and a task's hours.
 */
interface Readers {
  usernamesOf: (projectId: number) => Promise<Map<number, string>>;
  tasksOf: (projectId: number) => Promise<TaigaProjectTask[]>;
  taskHoursOf: (projectId: number, taskId: number) => Promise<Hours>;
  milestonesOf: (projectId: number) => Promise<TaigaMilestone[]>;
  backlogOn: (projectId: number) => Promise<boolean>;
}

/**
 * The sprints of `projects` whose days overlap the project's range (`rangeOf`), or with `selection` the sprint chosen
 * in each project, with the stories you take part in and every task of them (with its Spent Time and Estimate), and
 * your tasks without a story; a sprint you take no part in, and those of a project whose Backlog module is off, are
 * left out. Reads each project's sprints (without `selection`), and, for a project with a sprint to report, its
 * stories and tasks.
 */
async function readSprintWork(
  client: TaigaClient,
  me: number,
  projects: { id: number; slug: string; name: string }[],
  rangeOf: (projectId: number) => DayRange,
  selection: Map<number, SelectedSprint> | null,
  readers: Readers,
): Promise<SprintWork[]> {
  const work: SprintWork[] = [];
  for (const project of projects) {
    const range = rangeOf(project.id);
    const chosen = selection?.get(project.id);
    const sprints: Pick<TaigaMilestone, 'id' | 'name' | 'start' | 'finish' | 'closed'>[] =
      selection === null ? (await readers.milestonesOf(project.id)).filter((sprint) => sprint.start <= range.to && sprint.finish >= range.from) : chosen === undefined ? [] : [chosen];
    if (sprints.length === 0 || !(await readers.backlogOn(project.id))) continue;
    const [stories, tasks, usernames] = await Promise.all([client.listStories(project.id), readers.tasksOf(project.id), readers.usernamesOf(project.id)]);
    const nameOf = (id: number) => usernames.get(id) ?? id;
    const hoursOfTask = (task: TaigaProjectTask) => readers.taskHoursOf(project.id, task.id);
    const taskOf = async (task: TaigaProjectTask): Promise<SprintTask> => ({
      id: task.id,
      ref: task.ref,
      subject: task.subject,
      status: task.status,
      isClosed: task.isClosed,
      assignee: task.assignedTo === null ? null : nameOf(task.assignedTo),
      yours: task.assignedTo === me,
      closedAt: task.closedAt,
      closedInPeriod: inRange(task.closedAt, range),
      ...(await hoursOfTask(task)),
    });
    for (const sprint of sprints) {
      const sprintStories = stories.filter((story) => story.milestone === sprint.id).sort((a, b) => a.ref - b.ref);
      const storyIds = new Set(sprintStories.map((story) => story.id));
      // A story's tasks follow it into the sprint; a task without a story is in the sprint by its own milestone.
      const sprintTasks = tasks.filter((task) => (task.userStory === null ? task.milestone === sprint.id : storyIds.has(task.userStory))).sort((a, b) => a.ref - b.ref);
      const tasksByStory = Map.groupBy(sprintTasks, (task) => task.userStory);
      const entries: SprintStory[] = [];
      for (const story of sprintStories) {
        const storyTasks = tasksByStory.get(story.id) ?? [];
        const yours = story.assignedUsers.includes(me);
        if (!yours && !storyTasks.some((task) => task.assignedTo === me)) continue;
        const assignees = story.assignedUsers.map(nameOf);
        const taskPeople = storyTasks.flatMap((task) => (task.assignedTo === null ? [] : [nameOf(task.assignedTo)]));
        const people = [...new Set([...assignees, ...taskPeople])];
        entries.push({ id: story.id, ref: story.ref, subject: story.subject, status: story.status, isClosed: story.isClosed, assignees, yours, people, tasks: await Promise.all(storyTasks.map(taskOf)) });
      }
      const yourTasks = sprintTasks.filter((task) => task.assignedTo === me);
      const withoutStory = await Promise.all(yourTasks.filter((task) => task.userStory === null).map(taskOf));
      if (entries.length === 0 && withoutStory.length === 0) continue;
      const yourHours = await Promise.all(yourTasks.map(hoursOfTask));
      work.push({
        project: { id: project.id, slug: project.slug, name: project.name },
        id: sprint.id,
        name: sprint.name,
        start: sprint.start,
        finish: sprint.finish,
        closed: sprint.closed,
        totals: {
          stories: sprintStories.length,
          storiesClosed: sprintStories.filter((story) => story.isClosed).length,
          tasks: sprintTasks.length,
          tasksClosed: sprintTasks.filter((task) => task.isClosed).length,
        },
        yourTasks: {
          total: yourTasks.length,
          closed: yourTasks.filter((task) => task.isClosed).length,
          closedInPeriod: yourTasks.filter((task) => inRange(task.closedAt, range)).length,
          spentTime: sumKnown(yourHours.map((hours) => hours.spentTime)),
          estimate: sumKnown(yourHours.map((hours) => hours.estimate)),
          spentInPeriod: sumKnown(yourTasks.flatMap((task, index) => (inRange(task.closedAt, range) ? [yourHours[index]!.spentTime] : []))),
        },
        stories: entries,
        tasksWithoutStory: withoutStory,
      });
    }
  }
  return work.sort((a, b) => a.project.slug.localeCompare(b.project.slug) || a.start.localeCompare(b.start) || a.id - b.id);
}

/**
 * Reads every story assigned to the user in the scope and keeps the Period's tickets (`isPeriodTicket`) and, outside
 * the period, the planned tickets (the plan holds those not finished) and the tickets finished in the range without a
 * due date (warned of), with assignee usernames, finishing day, due status and work (`workOf`): its own Spent Time and
 * Estimate, and those of its tasks when it lacks Spent Time or any estimate (one request per item, only in projects
 * with such attributes). Finished tickets, and the Done stories that may be kept (`mayBelong`), have their history read
 * (one request each), with their project's statuses. With `sprints` (the default), also the Sprint work of the
 * projects in scope (`readSprintWork`). With `sprint` (`CURRENT_SPRINT` or a sprint name), each project in scope run in
 * sprints has its sprint chosen: there the period is that sprint's days, its Period's tickets are the stories of that
 * sprint, and its Sprint work is that sprint alone; `range` may then be null with `scope.project` (the period is the
 * sprint's days), and a project without such a sprint, or run on a Kanban board, is a SprintNotFoundError. With
 * `endOfDay`, the plan starts on the next working day, as after 17:00 (`planStart`). With `newWork`, also the plan with
 * that new work (`planNewWork`). A `projectName` no project of the user's matches is a ProjectNotFoundError.
 */
export async function readTickets(
  client: TaigaClient,
  range: DayRange | null,
  now: Date,
  scope: TicketsScope = {},
  { endOfDay = false, sprints = true, sprint, newWork }: { endOfDay?: boolean; sprints?: boolean; sprint?: string; newWork?: NewWorkRequest[] } = {},
): Promise<TicketsReport> {
  const today = localDay(now);
  const me = await client.getMe();
  const named = scope.projectName?.toLowerCase();
  const inScope = (project: { name: string }) => named === undefined || project.name.toLowerCase().includes(named);
  const projects = scope.project ? [scope.project] : sprints || sprint !== undefined || named !== undefined ? (await client.listMemberProjects(me.id)).filter(inScope) : [];
  if (named !== undefined && projects.length === 0) throw new ProjectNotFoundError(`no project of yours on ${client.apiUrl} has a name containing "${scope.projectName}"`);
  const details = new Map<number, Promise<TaigaProjectDetail | undefined>>();
  const detailOf = (projectId: number) => details.get(projectId) ?? details.set(projectId, client.findProject(projectId)).get(projectId)!;
  const usernamesOf = async (projectId: number) => new Map((await detailOf(projectId))?.members.map((member) => [member.id, member.username]));
  const milestones = new Map<number, Promise<TaigaMilestone[]>>();
  const milestonesOf = (projectId: number) => milestones.get(projectId) ?? milestones.set(projectId, client.listMilestones(projectId)).get(projectId)!;
  const backlogOn = async (projectId: number) => (await detailOf(projectId))?.modules.is_backlog_activated === true;
  const methodOf = async (projectId: number): Promise<WorkMethod> => {
    if (!(await backlogOn(projectId))) return 'kanban';
    const since = addDays(today, -SPRINT_GAP_DAYS);
    return (await milestonesOf(projectId)).some((sprint) => sprint.finish >= since) ? 'scrum' : 'kanban';
  };
  const selectedSprints: SelectedSprint[] = [];
  if (sprint !== undefined) {
    for (const project of projects) {
      const all = await milestonesOf(project.id);
      // A sprint named is reported in any project; the current sprint only in a Scrum project.
      const current = sprint === CURRENT_SPRINT ? currentSprintOf(all, today) : undefined;
      const chosen =
        sprint === CURRENT_SPRINT ? (current && (await methodOf(project.id)) === 'scrum' ? current : undefined) : all.find((candidate) => candidate.name.trim().toLowerCase() === sprint.toLowerCase());
      if (chosen === undefined) continue;
      const { id, name, start, finish, closed } = chosen;
      selectedSprints.push({ project: { id: project.id, slug: project.slug, name: project.name }, id, name, start, finish, closed });
    }
    selectedSprints.sort((a, b) => a.project.slug.localeCompare(b.project.slug));
    if (scope.project && selectedSprints.length === 0) {
      const { slug, id } = scope.project;
      throw new SprintNotFoundError(
        sprint !== CURRENT_SPRINT
          ? `project ${slug} has no sprint named "${sprint}"`
          : (await methodOf(id)) === 'kanban'
            ? `project ${slug} is run on a Kanban board: no sprint of it runs, is to come or finished in the last ${SPRINT_GAP_DAYS} days, or its Backlog module is off`
            : `no sprint of project ${slug} has started by ${today}`,
      );
    }
  }
  const sprintOf = new Map(selectedSprints.map((selected) => [selected.project.id, selected]));
  const sprintRanges = new Map(selectedSprints.map((selected) => [selected.project.id, dayRange(selected.start, selected.finish)]));
  if (range === null && (scope.project === undefined || sprint === undefined)) throw new Error('readTickets needs a range, unless one project has a sprint chosen');
  const period = range ?? sprintRanges.get(scope.project!.id)!;
  const rangeOf = (projectId: number) => sprintRanges.get(projectId) ?? period;
  const holdsToday = (projectRange: DayRange) => projectRange.from <= today && today <= projectRange.to;
  const assigned = (await client.listAssignedStories(me.id, scope.project?.id)).flatMap((story) => {
    const progress = PROGRESS_GROUPS.find((group) => group === story.status);
    return inScope(story.project) && progress !== undefined ? [{ story, progress, isFinished: FINISHED[progress] === true }] : [];
  });
  // The sprints whose stories are a project's Period's tickets: the sprint chosen in it, else in a Scrum project those
  // overlapping its range; null in a Kanban project, whose Period's tickets go by due date.
  const sprintsOf = new Map<number, Map<number, SprintDays> | null>();
  for (const projectId of new Set(assigned.map(({ story }) => story.project.id))) {
    const chosen = sprintOf.get(projectId);
    const projectRange = rangeOf(projectId);
    let projectSprints: Map<number, SprintDays> | null = null;
    if (chosen !== undefined) projectSprints = new Map([[chosen.id, chosen]]);
    else if ((await methodOf(projectId)) === 'scrum') {
      const overlapping = (await milestonesOf(projectId)).filter((candidate) => candidate.start <= projectRange.to && candidate.finish >= projectRange.from);
      projectSprints = new Map(overlapping.map((candidate) => [candidate.id, candidate]));
    }
    sprintsOf.set(projectId, projectSprints);
  }
  // A planned ticket is kept wherever it belongs; a Done story only when it may be kept.
  const candidates = assigned.filter(({ story, progress }) => {
    const projectRange = rangeOf(story.project.id);
    return progress !== 'Done' || mayBelong(story, projectRange, sprintsOf.get(story.project.id)!);
  });
  const statuses = new Map<number, Map<number, TaigaStatus>>();
  const histories = new Map<number, TaigaHistoryEntry[]>();
  for (const [projectId, group] of Map.groupBy(candidates, ({ story }) => story.project.id)) {
    const finished = group.filter(({ isFinished }) => isFinished);
    if (finished.length === 0) continue;
    statuses.set(projectId, new Map((await client.listStatuses('story', projectId)).map((status) => [status.id, status])));
    const read = await readHistories(client, group[0]!.story.project, finished.map(({ story }) => ({ type: 'story', id: story.id, fingerprint: null })));
    for (const [id, entries] of read.story) histories.set(id, entries);
  }
  const stories = candidates.flatMap((candidate) => {
    const { story, progress, isFinished } = candidate;
    const projectRange = rangeOf(story.project.id);
    const sprintDays = sprintsOf.get(story.project.id)!;
    let doneAt: string | null = null;
    let finishedAt: string | null = null;
    let lateReason: string | null = null;
    if (isFinished) {
      const history = histories.get(story.id) ?? [];
      const projectStatuses = statuses.get(story.project.id)!;
      const name = (status: TaigaHistoryStatus | null) => historyStatusName(status, projectStatuses);
      // A Done ticket moved to Done on its last move into Done, else when Taiga closed it; it finishes on its last
      // finishing move, else when it moved to Done (a Ready for test ticket without one has no finishing day).
      const doneMove = progress === 'Done' ? history.findLast(({ status }) => status !== null && name(status.to) === 'Done' && name(status.from) !== 'Done') : undefined;
      doneAt = progress === 'Done' ? (doneMove?.at ?? story.closedAt) : null;
      const intoFinished = ({ status }: TaigaHistoryEntry) => status !== null && FINISHED[name(status.to) ?? ''] === true;
      // Into Ready for test or Done from a status that is neither (none counts as neither).
      const finishingMove = history.findLast((entry) => intoFinished(entry) && FINISHED[name(entry.status!.from) ?? ''] !== true) ?? doneMove;
      finishedAt = finishingMove?.at ?? doneAt;
      lateReason = finishingMove === undefined ? null : lateReasonOf(finishingMove, history, intoFinished);
    }
    const inPeriod = isPeriodTicket(story, isFinished, projectRange, sprintDays, holdsToday(projectRange));
    const finishedInRange = inRange(finishedAt, projectRange);
    // Outside the period a Done story is kept only when it finished in the range without a due date, going by due dates.
    if (!inPeriod && progress === 'Done' && !(sprintDays === null && story.dueDate === null && finishedInRange)) return [];
    const days = story.milestone === null ? undefined : sprintDays?.get(story.milestone);
    const dueOutsideSprint = inPeriod && days !== undefined && story.dueDate !== null && (story.dueDate < days.start || story.dueDate > days.finish);
    return [{ ...candidate, doneAt, finishedAt, lateReason, inPeriod, finishedInRange, dueOutsideSprint }];
  });
  const hourAttributesOf = async (projectId: number, type: 'story' | 'task'): Promise<HourAttributes> => {
    const attributes = (await detailOf(projectId))?.customAttributes[type];
    return { spent: attributeIdOf(attributes, 'spent time'), estimate: attributeIdOf(attributes, 'estimate') };
  };
  const projectTasks = new Map<number, Promise<TaigaProjectTask[]>>();
  const tasksOf = (projectId: number) => projectTasks.get(projectId) ?? projectTasks.set(projectId, client.listProjectTasks(projectId)).get(projectId)!;
  const taskHours = new Map<number, Promise<Hours>>();
  const taskHoursOf = (projectId: number, taskId: number) => taskHours.get(taskId) ?? taskHours.set(taskId, readHours(client, 'task', taskId, hourAttributesOf(projectId, 'task'))).get(taskId)!;
  /** The hours of every task of `story`; none read when its project has no task Spent Time or Estimate. */
  const storyTaskHours = async (story: TaigaAssignedStory): Promise<Hours[]> => {
    const { spent, estimate } = await hourAttributesOf(story.project.id, 'task');
    if (spent === undefined && estimate === undefined) return [];
    const storyTasks = (await tasksOf(story.project.id)).filter((task) => task.userStory === story.id);
    return Promise.all(storyTasks.map((task) => taskHoursOf(story.project.id, task.id)));
  };
  const usernames = new Map<number, Map<number, string>>();
  const methods = new Map<number, WorkMethod>();
  for (const projectId of new Set(stories.map(({ story }) => story.project.id))) {
    usernames.set(projectId, await usernamesOf(projectId));
    methods.set(projectId, await methodOf(projectId));
  }
  const tickets: Ticket[] = [];
  const outsidePeriod: Ticket[] = [];
  const finishedInRange = new Set<Ticket>();
  const dueOutsideSprint = new Set<Ticket>();
  for (const { story, progress, isFinished, doneAt, finishedAt, lateReason, inPeriod, ...flags } of stories) {
    const own = await readHours(client, 'story', story.id, hourAttributesOf(story.project.id, 'story'));
    // Its tasks count only for what the story itself lacks: Spent Time, or any estimate.
    const tasks = own.spentTime === null || (story.totalPoints === null && own.estimate === null) ? await storyTaskHours(story) : [];
    const work = workOf(story.totalPoints, own, tasks, isFinished);
    const dueStatus = dueStatusOf(story.dueDate, isFinished, finishedAt, today);
    const ticket: Ticket = {
      id: story.id,
      ref: story.ref,
      subject: story.subject,
      status: story.status,
      progress,
      isFinished,
      project: story.project,
      sprint: story.milestone,
      assignees: story.assignedUsers.map((id) => usernames.get(story.project.id)?.get(id) ?? id),
      dueDate: story.dueDate,
      closedAt: doneAt,
      finishedAt,
      dueStatus,
      lateReason: dueStatus === 'Late' ? lateReason : null,
      effort: work.effort,
      effortSource: work.effortSource,
      points: story.totalPoints,
      spentTime: work.spentTime,
      spentSource: work.spentSource,
      estimate: work.estimate,
      estimateSource: work.estimateSource,
      remainingWork: work.remainingWork,
      latestStartDay: work.remainingWork === null || story.dueDate === null ? null : latestStartDayOf(work.remainingWork, story.dueDate),
      plannedFinishDay: null,
      atRisk: false,
      sharingTickets: [],
    };
    (inPeriod ? tickets : outsidePeriod).push(ticket);
    if (flags.finishedInRange) finishedInRange.add(ticket);
    if (flags.dueOutsideSprint) dueOutsideSprint.add(ticket);
  }
  tickets.sort(compareTickets);
  outsidePeriod.sort(compareTickets);
  const listed = [...tickets, ...outsidePeriod];
  const planned = listed.filter((ticket) => !ticket.isFinished);
  const start = planStart(now, endOfDay);
  const plan = planTickets(planned, start);
  const atRisk = planned.filter((ticket) => ticket.atRisk);
  return {
    user: { id: me.id, username: me.username },
    project: scope.project?.slug ?? null,
    projectName: scope.projectName ?? null,
    range: { from: period.from, to: period.to, start: period.start.toISOString(), end: period.end.toISOString() },
    sprint: sprint ?? null,
    selectedSprints,
    today,
    generatedAt: now.toISOString(),
    tickets,
    outsidePeriod,
    days: daysOf(tickets, period),
    summary: summarize(tickets, methods),
    plan,
    sprints: sprints ? await readSprintWork(client, me.id, projects, rangeOf, sprint === undefined ? null : sprintOf, { usernamesOf, tasksOf, taskHoursOf, milestonesOf, backlogOn }) : [],
    warnings: {
      overdue: tickets.filter((ticket) => !ticket.isFinished && ticket.dueStatus === 'Overdue').map(ticketId),
      noDueDate: listed.filter((ticket) => ticket.dueDate === null && (!ticket.isFinished || finishedInRange.has(ticket))).map(ticketId),
      noEstimate: planned.filter((ticket) => ticket.estimate === null).map(ticketId),
      lateStart: planned.filter((ticket) => ticket.progress === 'Ready' && ticket.latestStartDay !== null && today >= ticket.latestStartDay).map(ticketId),
      atRisk: atRisk.map(ticketId),
      lateWithoutReason: tickets.filter((ticket) => ticket.dueStatus === 'Late' && ticket.lateReason === null).map(ticketId),
      dueOutsideSprint: tickets.filter((ticket) => dueOutsideSprint.has(ticket)).map(ticketId),
    },
    replan: atRisk.map((ticket) => replanOf(ticket, today)),
    newWork: newWork && newWork.length > 0 ? planNewWork(planned, newWork, start, today) : null,
    notes: {
      bulkCloses: bulkCloses(tickets),
      missingEffort: tickets.filter((ticket) => ticket.effort === null).map(ticketId),
    },
  };
}

/** `3.5h`, `3.5h (from tasks)`, `5h (estimated from points)`, `4h (estimated from Estimate)`, or `no effort`. */
function formatEffort(ticket: Ticket): string {
  if (ticket.effort === null) return 'no effort';
  if (ticket.effortSource === 'spent') return ticket.spentSource === 'tasks' ? `${ticket.effort}h (from tasks)` : `${ticket.effort}h`;
  const from = { points: 'points', estimate: 'Estimate', tasks: "tasks' Estimate" }[ticket.estimateSource!];
  return `${ticket.effort}h (estimated from ${from})`;
}

/** `On time 2, Late 1`: each count of a summary record. */
const formatCounts = (counts: Record<string, number>) =>
  Object.entries(counts)
    .map(([name, n]) => `${name} ${n}`)
    .join(', ');

/** `remaining 5h, start by 2026-11-20, planned finish 2026-11-23 (at risk)` as far as the ticket has them, or nothing. */
function formatPlanned(ticket: Ticket): string {
  if (ticket.remainingWork === null) return '';
  const parts = [`remaining ${ticket.remainingWork}h`];
  if (ticket.latestStartDay !== null) parts.push(`start by ${ticket.latestStartDay}`);
  if (ticket.plannedFinishDay !== null) parts.push(`planned finish ${ticket.plannedFinishDay}${ticket.atRisk ? ' (at risk)' : ''}`);
  return `${parts.join(', ')}  `;
}

/** `Closed  son.do (you)  closed 2026-11-18 10:00  spent 3h, estimate 4h  Form`: one task of a sprint. */
function formatSprintTask(task: SprintTask): string {
  const assignee = task.assignee === null ? 'unassigned' : `${task.assignee}${task.yours ? ' (you)' : ''}`;
  const closed = task.closedAt === null ? '' : `closed ${localMinute(task.closedAt)}  `;
  const hours = [task.spentTime === null ? [] : [`spent ${task.spentTime}h`], task.estimate === null ? [] : [`estimate ${task.estimate}h`]].flat();
  return `#${task.ref}  ${task.status}  ${assignee}  ${closed}${hours.length === 0 ? '' : `${hours.join(', ')}  `}${task.subject}`;
}

/**
 * Text form: the totals (tickets and effort; by progress group; finished and not finished tickets by due status), the
 * sprints `--sprint` chose, the plan by working day, one block per project (most tickets first, with how it is run)
 * with one line per ticket, the sprints of the period with your stories and their tasks, then the warnings that have
 * tickets and the re-plan.
 */
export function formatTicketsText(report: TicketsReport): string {
  const { tickets, summary, plan, warnings, replan } = report;
  const scope = report.project !== null ? ` in ${report.project}` : report.projectName !== null ? ` in projects named *${report.projectName}*` : '';
  const { effort, finished, notFinished } = summary;
  const finishedCounts = formatCounts(finished.byDueStatus) + (finished.withoutFinishingDay > 0 ? `, without a finishing day ${finished.withoutFinishingDay}` : '');
  const lines = [
    `Tickets ${report.range.from} to ${report.range.to}${scope}, assigned to ${report.user.username}, today ${report.today}: ${summary.tickets},` +
      ` effort ${effort.hours}h (Spent Time ${effort.spent.tickets} tickets, points ${effort.points.tickets} tickets, Estimate ${effort.estimate.tickets} tickets)`,
    `Progress: ${formatCounts(summary.byProgress)}`,
    `Not finished ${notFinished.total}: ${formatCounts(notFinished.byDueStatus)}`,
    `Finished ${finished.total}: ${finishedCounts}`,
    ...(report.sprint === null
      ? []
      : [
          `Sprint ${report.sprint}: ` +
            (report.selectedSprints.length === 0
              ? 'none in these projects'
              : report.selectedSprints.map((selected) => `${selected.project.slug} ${selected.name}, ${selected.start} to ${selected.finish}${selected.closed ? ' (closed)' : ''}`).join('; ')),
        ]),
    '',
    plan.days.length === 0 ? `Plan from ${plan.start}: no remaining work to plan` : `Plan from ${plan.start}, ${DAY_HOURS} per working day:`,
    ...plan.days.map(
      ({ date, hours, entries }) =>
        `  ${date} ${weekdayName(date, 'en')}  ${hours}h: ${entries.map((entry) => `${ticketLabel(entry)} ${entry.hours}h`).join(', ')}`,
    ),
  ];
  const byProject = Map.groupBy(tickets, (ticket) => ticket.project.slug);
  for (const project of summary.projects) {
    lines.push('', `${project.slug} (${project.name}, ${project.method}): ${project.tickets}`);
    for (const ticket of byProject.get(project.slug) ?? []) {
      const state = ticket.isFinished ? (ticket.finishedAt === null ? 'finished' : `finished ${localMinute(ticket.finishedAt)}`) : 'not finished';
      const reason = ticket.lateReason === null ? '' : `  (late reason: ${ticket.lateReason.replace(/\s+/g, ' ')})`;
      lines.push(
        `  #${ticket.ref}  ${ticket.progress}  ${ticket.dueStatus ?? 'unknown'}  due ${ticket.dueDate ?? '-'}  ${state}  ${formatEffort(ticket)}  ${formatPlanned(ticket)}${ticket.subject}${reason}`,
      );
    }
  }
  if (report.sprints.length > 0) lines.push('', 'Sprints:');
  for (const sprint of report.sprints) {
    const { totals, yourTasks } = sprint;
    const hours = [
      yourTasks.spentTime === null ? [] : [`spent ${yourTasks.spentTime}h`],
      yourTasks.estimate === null ? [] : [`estimate ${yourTasks.estimate}h`],
      yourTasks.spentInPeriod === null ? [] : [`spent ${yourTasks.spentInPeriod}h on those closed in the period`],
    ].flat();
    lines.push(
      `  ${sprint.project.slug} ${sprint.name}, ${sprint.start} to ${sprint.finish}${sprint.closed ? ' (closed)' : ''}: stories ${totals.storiesClosed}/${totals.stories} closed,` +
        ` tasks ${totals.tasksClosed}/${totals.tasks} closed; your tasks ${yourTasks.closed}/${yourTasks.total} closed, ${yourTasks.closedInPeriod} in the period` +
        (hours.length === 0 ? '' : `; ${hours.join(', ')}`),
    );
    for (const story of sprint.stories) {
      lines.push(`    #${story.ref}  ${story.status}  ${story.people.join(', ') || 'nobody'}  ${story.subject}`, ...story.tasks.map((task) => `      ${formatSprintTask(task)}`));
    }
    if (sprint.tasksWithoutStory.length > 0) lines.push('    No story:', ...sprint.tasksWithoutStory.map((task) => `      ${formatSprintTask(task)}`));
  }
  // Each At risk ticket has its re-plan entry, in the same order, with the tickets sharing its days.
  const atRisk = replan.map(({ sharingTickets, ...id }) =>
    sharingTickets.length === 0 ? ticketLabel(id) : `${ticketLabel(id)} (shares its days with ${sharingTickets.map((other) => ticketLabel(other)).join(', ')})`,
  );
  const labels = (ids: TicketId[]) => ids.map((id) => ticketLabel(id));
  const warningLines = (
    [
      ['Overdue', labels(warnings.overdue)],
      ['No due date', labels(warnings.noDueDate)],
      ['No estimate', labels(warnings.noEstimate)],
      ['Late without reason', labels(warnings.lateWithoutReason)],
      ['Due outside its sprint', labels(warnings.dueOutsideSprint)],
      ['Late start', labels(warnings.lateStart)],
      ['At risk', atRisk],
    ] as const
  ).flatMap(([name, list]) => (list.length === 0 ? [] : [`  ${name}: ${list.join(', ')}`]));
  if (warningLines.length > 0) lines.push('', 'Warnings:', ...warningLines);
  if (replan.length > 0) {
    lines.push(
      '',
      'Re-plan, written to Taiga only once approved:',
      ...replan.map((entry) => `  ${ticketLabel(entry)} due ${entry.dueDate} -> ${entry.proposedDueDate}: ${entry.comment}`),
    );
  }
  if (report.newWork) {
    const { items, replan: moves } = report.newWork;
    lines.push(
      '',
      'New work, planned before the tickets due the same day:',
      ...items.map((item) => {
        const due = item.dueDate === null ? `due ${item.suggestedDueDate} (suggested)` : `due ${item.dueDate} (suggested ${item.suggestedDueDate})`;
        const same = item.sameDueDate.length === 0 ? '' : `, same due date as ${labels(item.sameDueDate).join(', ')}`;
        return `  ${item.key} ${item.hours}h: ${due}, planned finish ${item.plannedFinishDay}${item.atRisk ? ' (at risk)' : ''}${same}`;
      }),
    );
    if (moves.length > 0) {
      lines.push(
        'Re-plan with the new work, written to Taiga only once approved:',
        ...moves.map((entry) => `  ${ticketLabel(entry)} due ${entry.dueDate} -> ${entry.proposedDueDate}: ${entry.comment}`),
      );
    }
  }
  return `${lines.join('\n')}\n`;
}
