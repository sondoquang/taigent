// `taigent status`, `taigent comment` and `taigent due`: edit one ticket (GLOSSARY.md) of the authenticated user, named
// by its ref in one project. Only the user's own tickets can be edited: a story assigned to someone else is not found.

import { type TaigaAssignedStory, type TaigaClient, TaigaConflictError, type TaigaStatus } from './taiga/client.ts';
import { attributeIdOf, hoursOf } from './tickets.ts';

/** The ticket, status or ref the user named does not exist (for them). Maps to ExitCode.Usage. */
export class TicketError extends Error {}

const REF = /^#?(\d+)$/;

/** The ref of `84` or `#84`, or undefined. */
export function parseRef(value: string): number | undefined {
  const match = REF.exec(value);
  return match ? Number(match[1]) : undefined;
}

/** How the output names a ticket. */
export interface TicketRef {
  id: number;
  ref: number;
  subject: string;
  project: { id: number; slug: string; name: string };
}

const ticketRefOf = ({ id, ref, subject, project }: TaigaAssignedStory): TicketRef => ({ id, ref, subject, project });

/** The `--json` output of `taigent status`. */
export interface StatusChange {
  ticket: TicketRef;
  from: string;
  to: string;
  /** Whether the new status is a closed one (`Done`, `Archived` in the default template). */
  isClosed: boolean;
  /** False when the ticket already had that status: the status was not written. */
  changed: boolean;
  /** With `--spent`: the story's "Spent Time" before and after (hours); `changed` false when it already held it. Else null. */
  spentTime: { from: number | null; to: number; changed: boolean } | null;
  /** The `--reason` saved with the move as its comment; null when none was given or the status did not change. */
  reason: string | null;
}

/**
 * What `taigent status` may add to the move: the hours spent (`--spent`), that the ticket was tested and passed
 * (`--tested`), and why it is late (`--reason`); `today` (YYYY-MM-DD, local) tells whether its due date has passed.
 */
export interface StatusOptions {
  today: string;
  spent?: number;
  tested?: boolean;
  reason?: string;
}

/**
 * The statuses (template names, lower case) that finish the developer's part: moving into one needs the story's Spent
 * Time, and the reason it is late once its due date has passed.
 */
const FINISHING: Record<string, true> = { 'ready for test': true, done: true };

/** The `--json` output of `taigent comment`. */
export interface CommentAdded {
  ticket: TicketRef;
  comment: string;
}

/** The `--json` output of `taigent due`. */
export interface DueDateChange {
  ticket: TicketRef;
  /** The due date before (YYYY-MM-DD), null when the ticket had none. */
  from: string | null;
  to: string;
  /** False when the ticket already had that due date: the due date was not written. */
  changed: boolean;
  /** The comment added with it, or null. */
  comment: string | null;
}

/** The story `#ref` of project `slug` assigned to the authenticated user, or a TicketError. */
async function findOwnTicket(client: TaigaClient, slug: string, ref: number): Promise<TaigaAssignedStory> {
  const project = await client.getProjectBySlug(slug);
  const me = await client.getMe();
  const story = (await client.listAssignedStories(me.id, project.id)).find((candidate) => candidate.ref === ref);
  if (!story) throw new TicketError(`#${ref} is not a ticket of ${me.username} in ${slug} (no user story #${ref} assigned to them)`);
  return story;
}

/** The status named `name` (trimmed, any case; its slug works too), or a TicketError listing the valid ones. */
function findStatus(statuses: TaigaStatus[], name: string, slug: string): TaigaStatus {
  const wanted = name.trim().toLowerCase();
  const status = statuses.find((candidate) => candidate.name.trim().toLowerCase() === wanted || candidate.slug === wanted);
  if (!status) throw new TicketError(`unknown user story status "${name}" in ${slug}; use one of: ${statuses.map((s) => s.name).join(', ')}`);
  return status;
}

/** A conflict names the ticket, like apply names the item key. */
async function withTicketKey<T>(ref: number, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (error instanceof TaigaConflictError) throw new TaigaConflictError(error.message, `#${ref}`);
    throw error;
  }
}

/**
 * Moves the user's ticket `#ref` of `slug` to the status named `statusName`, after writing `spent` into the story's
 * "Spent Time" when given. Moving into Ready for test or Done needs a Spent Time, on Taiga already or as `spent`
 * (unless the project has no such attribute), and a `reason` when its due date is before `today`; moving into Done
 * needs `tested`; otherwise a TicketError, before anything is written. The reason is saved with the status, in the
 * same write, as its comment. Writes nothing it already holds.
 */
export async function setTicketStatus(client: TaigaClient, slug: string, ref: number, statusName: string, { today, spent, tested = false, reason }: StatusOptions): Promise<StatusChange> {
  const story = await findOwnTicket(client, slug, ref);
  const status = findStatus(await client.listStatuses('story', story.project.id), statusName, slug);
  const changed = status.name !== story.status;
  const target = status.name.trim().toLowerCase();
  if (changed && target === 'done' && !tested) throw new TicketError(`moving #${ref} to ${status.name} needs --tested: confirm that it was tested and passed`);
  const finishes = changed && FINISHING[target] === true;
  if (finishes && reason === undefined && story.dueDate !== null && story.dueDate < today) {
    throw new TicketError(`#${ref} was due ${story.dueDate}: moving it to ${status.name} needs the reason it is late, e.g. taigent status --project ${slug} ${ref} --reason '<why>' ${status.name}`);
  }
  const attributeId = spent !== undefined || finishes ? attributeIdOf((await client.findProject(story.project.id))?.customAttributes.story, 'spent time') : undefined;
  let spentTime: StatusChange['spentTime'] = null;
  if (attributeId === undefined) {
    if (spent !== undefined) throw new TicketError(`${slug} has no user story attribute "Spent Time": --spent has nowhere to go`);
  } else {
    const current = await client.getAttributeValues('story', story.id);
    const from = hoursOf(current.values, attributeId);
    if (spent === undefined && from === null) {
      throw new TicketError(`#${ref} has no Spent Time: moving it to ${status.name} needs the hours you spent, e.g. taigent status --project ${slug} ${ref} --spent 3 ${status.name}`);
    }
    if (spent !== undefined) {
      spentTime = { from, to: spent, changed: spent !== from };
      if (spentTime.changed) await withTicketKey(ref, () => client.updateAttributeValues('story', story.id, { ...current.values, [String(attributeId)]: spent }, current.version));
    }
  }
  const written = changed ? (reason ?? null) : null;
  if (changed) await withTicketKey(ref, () => client.editStory(story.id, { status: status.id, ...(written === null ? {} : { comment: written }) }, story.version));
  return { ticket: ticketRefOf(story), from: story.status, to: status.name, isClosed: status.isClosed, changed, spentTime, reason: written };
}

/** Adds `comment` to the user's ticket `#ref` of `slug`. */
export async function commentTicket(client: TaigaClient, slug: string, ref: number, comment: string): Promise<CommentAdded> {
  const story = await findOwnTicket(client, slug, ref);
  await withTicketKey(ref, () => client.editStory(story.id, { comment }, story.version));
  return { ticket: ticketRefOf(story), comment };
}

/**
 * Sets the due date of the user's ticket `#ref` of `slug` to `dueDate` (YYYY-MM-DD) and adds `comment` when given, in
 * one write. Writes nothing when the ticket already has that due date and no comment was given.
 */
export async function setTicketDueDate(client: TaigaClient, slug: string, ref: number, dueDate: string, comment: string | null): Promise<DueDateChange> {
  const story = await findOwnTicket(client, slug, ref);
  const changed = story.dueDate !== dueDate;
  const edit = { ...(changed ? { dueDate } : {}), ...(comment === null ? {} : { comment }) };
  if (changed || comment !== null) await withTicketKey(ref, () => client.editStory(story.id, edit, story.version));
  return { ticket: ticketRefOf(story), from: story.dueDate, to: dueDate, changed, comment };
}
