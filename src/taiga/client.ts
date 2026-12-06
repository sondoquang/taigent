// Taiga client: owns all HTTP to the Taiga REST API (https://docs.taiga.io/api.html).
// Knows Taiga endpoints only, never manifests. Every request disables pagination, renews the access
// token once on 401 (`/auth/refresh`, else a new login, or the authorizer of a stored login) and backs off on 429.

import { randomUUID } from 'node:crypto';
import { openAsBlob } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { errorMessage, isRecord } from '../guards.ts';
import { ISSUE_VALUE_FIELDS, ITEM_TYPES, type IssueValueField, type ItemType } from '../items.ts';
import { Secrets } from '../secrets.ts';
import { mapLimited, TAIGA_CONCURRENCY } from './concurrency.ts';

/** Thrown for any Taiga/network failure. Maps to ExitCode.Taiga. Never contains credentials. */
export class TaigaError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'TaigaError';
    this.status = status;
  }
}

/**
 * A PATCH was refused because the object changed on Taiga since its `version` was read (OCC). The client throws it
 * without a key; the command that planned the write rethrows it with `key` naming what conflicted (an item key, or
 * `wiki:<slug>`), which the CLI reports.
 */
export class TaigaConflictError extends TaigaError {
  readonly key: string | undefined;

  constructor(message: string, key?: string) {
    super(message, 400);
    this.name = 'TaigaConflictError';
    this.key = key;
  }
}

/** Which secret Taiga rejected; lets the CLI name what to fix (a variable, or `taigent login`). */
export type TaigaCredentialKind = 'token' | 'password' | 'login';

/** Authentication failed and could not be recovered (login refused, or a token that can't be renewed). */
export class TaigaAuthError extends TaigaError {
  readonly credential: TaigaCredentialKind;

  constructor(credential: TaigaCredentialKind, message: string, status?: number) {
    super(message, status);
    this.name = 'TaigaAuthError';
    this.credential = credential;
  }
}

/**
 * Supplies the Authorization header of every request and renews it after a 401: a stored `taigent login`
 * (refresh or application token), or a fixed token.
 */
export interface TaigaAuthorizer {
  /** What a rejection is about, for the error the client throws. */
  readonly credential: TaigaCredentialKind;
  /** The current header value: `Bearer <token>` or `Application <token>`. */
  authorization(): string;
  /**
   * Called after Taiga answered 401 to `rejected` (the header that was sent). True when a newer header is available;
   * false, or a TaigaAuthError, when the credential cannot be renewed.
   */
  renew(rejected: string): Promise<boolean>;
}

/** The access/refresh token pair of a login (`POST /auth`) or a refresh (`POST /auth/refresh`). */
export interface TaigaTokenPair {
  accessToken: string;
  refreshToken: string;
}

export interface TaigaConnectOptions {
  /** Base API URL including `/api/v1`, as in TAIGA_API_URL. */
  apiUrl: string;
  /** Access token used as-is (no login). Without it, `credentials` or `authorizer` are required. */
  token?: string;
  /** Username/password for `POST /auth`; also used to log in again when a token can't be refreshed. */
  credentials?: { username: string; password: string };
  /** Supplies and renews the Authorization header instead of `token`/`credentials` (a stored `taigent login`). */
  authorizer?: TaigaAuthorizer;
  /** Milliseconds per second of 429 backoff (default 1000); tests shrink it. */
  retryUnitMs?: number;
  /**
   * Where the client registers every secret it holds (password, tokens), redacted from its error messages in case
   * Taiga echoes one back. The CLI passes its own, so its output redacts tokens the client obtained too.
   */
  secrets?: Secrets;
}

/** One project of a list (`GET /projects`): its identity and whether the caller is its admin. */
export interface TaigaProjectSummary {
  id: number;
  slug: string;
  name: string;
  iAmAdmin: boolean;
}

/** Custom attribute values of one item (`/{epics,userstories,tasks,issues}/custom-attributes-values/{id}`). */
export interface TaigaAttributeValues {
  /** Attribute id (as a string, like Taiga's JSON keys) → value. */
  values: Record<string, unknown>;
  /** OCC version of the values object (separate from the item's own version). */
  version: number;
}

/** Common shape of epics, user stories, tasks and issues. */
export interface TaigaItem {
  id: number;
  ref: number;
  version: number;
  project: number;
  subject: string;
  /**
   * Undefined when the item was read from a list (`GET /userstories?project=`, …): taiga-back's list serializers
   * leave the description out, only the detail (`GET /userstories/{id}`) has it; `describeItems` reads it.
   */
  description: string | undefined;
  /** Tag names (Taiga stores them lowercased). */
  tags: string[];
  /** Name of the item's status (`status_extra_info.name`), null when Taiga sends none. */
  status: string | null;
  /** Whether the item's status is closed (`status_extra_info.is_closed`, else the item's own `is_closed`). */
  isClosed: boolean;
}

export interface TaigaTask extends TaigaItem {
  /** Parent user story id, null for a task outside any story. */
  userStory: number | null;
}

/** An issue: an item plus the ids of its type, severity and priority (null when the project has none set). */
export interface TaigaIssue extends TaigaItem, Record<IssueValueField, number | null> {}

/** One issue type, severity or priority of a project (`GET /issue-types`, `/severities`, `/priorities`). */
export interface TaigaIssueValue {
  id: number;
  name: string;
}

export interface NewItem {
  project: number;
  subject: string;
  description: string;
  tags: string[];
  /** Tasks only: the parent user story. */
  user_story?: number;
  /** Issues only: ids of the project's issue type, severity and priority. */
  type?: number;
  severity?: number;
  priority?: number;
  /** Stories and tasks (`on_create`): status id, main assignee id; stories also every assignee id and points. */
  status?: number;
  assigned_to?: number;
  assigned_users?: number[];
  /** Stories only: role id → points id (Taiga's "dictionary of points"). */
  points?: Record<string, number>;
  /** Stories and tasks (`on_create`): the due date, YYYY-MM-DD. */
  due_date?: string;
}

/**
 * Manifest-managed fields an update may change (`user_story`: a task's parent; `type`, `severity`, `priority`: an
 * issue's value ids); everything else is left alone.
 */
export type ItemPatch = Partial<Pick<TaigaItem, 'subject' | 'description' | 'tags'> & Record<IssueValueField, number>> & { user_story?: number };

interface RequestOptions {
  query?: Record<string, string | number>;
  body?: unknown;
  /** Multipart body (attachments); used instead of `body`. */
  form?: FormData;
  /** On 401, renew the token and retry once (default true; off for the auth endpoints themselves). */
  reauthenticate?: boolean;
}

interface RawResponse {
  status: number;
  ok: boolean;
  retryAfter: string | null;
  text: string;
}

const MAX_ERROR_BODY = 500;
/** 429 handling: retries per request, and the longest single wait, in backoff units (seconds by default). */
const MAX_THROTTLE_RETRIES = 5;
const MAX_BACKOFF_UNITS = 60;

function field<T>(raw: Record<string, unknown>, name: string, type: 'number' | 'string' | 'boolean', what: string): T {
  const value = raw[name];
  if (typeof value !== type) throw new TaigaError(`unexpected Taiga response: ${what}.${name} is not a ${type}`);
  return value as T;
}

function parseItem(raw: unknown, what: string): TaigaItem {
  if (!isRecord(raw)) throw new TaigaError(`unexpected Taiga response: ${what} is not an object`);
  // Taiga returns tags as [name, color|null] pairs.
  const tags = Array.isArray(raw.tags) ? raw.tags.map((tag) => String(Array.isArray(tag) ? tag[0] : tag)) : [];
  const status = isRecord(raw.status_extra_info) ? raw.status_extra_info : {};
  return {
    id: field(raw, 'id', 'number', what),
    ref: field(raw, 'ref', 'number', what),
    version: field(raw, 'version', 'number', what),
    project: field(raw, 'project', 'number', what),
    subject: field(raw, 'subject', 'string', what),
    description: typeof raw.description === 'string' ? raw.description : undefined,
    tags,
    status: typeof status.name === 'string' ? status.name : null,
    isClosed: typeof status.is_closed === 'boolean' ? status.is_closed : raw.is_closed === true,
  };
}

function parseTask(raw: unknown): TaigaTask {
  const task = parseItem(raw, 'task');
  const userStory = isRecord(raw) && typeof raw.user_story === 'number' ? raw.user_story : null;
  return { ...task, userStory };
}

function parseIssue(raw: unknown): TaigaIssue {
  const issue = parseItem(raw, 'issue');
  const r = isRecord(raw) ? raw : {};
  const ids = Object.fromEntries(ISSUE_VALUE_FIELDS.map((name) => [name, typeof r[name] === 'number' ? r[name] : null]));
  return { ...issue, ...(ids as Record<IssueValueField, number | null>) };
}

/**
 * Taiga's names for each item type: its REST collection (`/userstories`, also used under attachments and custom
 * attribute values), its custom attribute and status prefix (`/userstory-custom-attributes`,
 * `userstory_custom_attributes` of a project, `/userstory-statuses`) and how messages name it.
 */
const TAIGA_ITEM: Record<ItemType, { collection: string; attributes: string; what: string }> = {
  epic: { collection: 'epics', attributes: 'epic', what: 'epic' },
  story: { collection: 'userstories', attributes: 'userstory', what: 'user story' },
  task: { collection: 'tasks', attributes: 'task', what: 'task' },
  issue: { collection: 'issues', attributes: 'issue', what: 'issue' },
};

/** Taiga's collection of each issue value field's project values (`GET /issue-types?project=`). */
const TAIGA_ISSUE_VALUES: Record<IssueValueField, { collection: string; what: string }> = {
  type: { collection: 'issue-types', what: 'issue type' },
  severity: { collection: 'severities', what: 'severity' },
  priority: { collection: 'priorities', what: 'priority' },
};

function parseItemOf(type: ItemType, raw: unknown): TaigaItem {
  if (type === 'task') return parseTask(raw);
  if (type === 'issue') return parseIssue(raw);
  return parseItem(raw, TAIGA_ITEM[type].what);
}

function parseList<T>(raw: unknown, what: string, parse: (item: unknown) => T): T[] {
  if (!Array.isArray(raw)) throw new TaigaError(`unexpected Taiga response: ${what} list is not an array`);
  return raw.map(parse);
}

// ---- Bootstrap types (project configuration) ------------------------------------------------------

/** Project module flags, as in `PATCH /projects/{id}`. */
export const MODULE_FLAGS = ['is_epics_activated', 'is_backlog_activated', 'is_kanban_activated', 'is_issues_activated', 'is_wiki_activated'] as const;
export type ModuleFlag = (typeof MODULE_FLAGS)[number];

export interface TaigaUser {
  id: number;
  username: string;
  email: string | null;
}

export interface TaigaRole {
  id: number;
  name: string;
  slug: string;
  /** Whether a story's points for this role count in its total (`computable`; Product Owner and Stakeholder do not). */
  computable: boolean;
}

/** One points value of a project's estimation scale (`points` of the project detail), e.g. `1/2` = 0.5; `?` is null. */
export interface TaigaPointsValue {
  id: number;
  name: string;
  value: number | null;
}

export interface TaigaProjectTemplate {
  id: number;
  name: string;
  slug: string;
  modules: Record<ModuleFlag, boolean>;
  /** Roles a project created from the template gets (no ids yet). */
  roles: { name: string; slug: string }[];
}

export interface TaigaCustomAttribute {
  id: number;
  name: string;
}

export interface TaigaProjectDetail {
  id: number;
  slug: string;
  name: string;
  iAmAdmin: boolean;
  modules: Record<ModuleFlag, boolean>;
  /** Tag → color (null when the tag has no color), including tags only used by items. */
  tagsColors: Record<string, string | null>;
  roles: TaigaRole[];
  /** Active members (accepted memberships). */
  members: { id: number; username: string }[];
  customAttributes: Record<ItemType, TaigaCustomAttribute[]>;
  /** The estimation scale of the project's stories, in Taiga's order. */
  points: TaigaPointsValue[];
  /** The user story and task statuses (`us_statuses`, `task_statuses`), in Taiga's order. */
  statuses: { story: TaigaStatus[]; task: TaigaStatus[] };
}

export interface TaigaMembership {
  id: number;
  role: number;
  /** Null for a pending invitation. */
  user: number | null;
  /** E-mail the invitation was sent to. */
  email: string | null;
  /** E-mail of the member's account. */
  userEmail: string | null;
}

export interface NewProject {
  name: string;
  description: string;
  creation_template: number;
  is_private: boolean;
}

export interface NewCustomAttribute {
  project: number;
  name: string;
  description: string;
  type: string;
}

export interface NewMembership {
  project: number;
  role: number;
  /** Username or e-mail. */
  username: string;
}

export interface TaigaWikiPage {
  id: number;
  slug: string;
  /** Markdown. */
  content: string;
  version: number;
}

/** What an attachment hangs off: an item or a wiki page (`/{epics,userstories,tasks,wiki}/attachments`). */
export type AttachmentTargetType = ItemType | 'wiki';

export interface TaigaAttachment {
  id: number;
  /** Id of the epic, user story, task, issue or wiki page. */
  objectId: number;
  name: string;
  size: number;
  sha1: string;
  /** Where Taiga serves the file (`url`), null when it sends none. */
  url: string | null;
  description: string;
}

export interface NewAttachment {
  project: number;
  object_id: number;
  /** Local path of the file to upload. */
  file: string;
  /** File name sent with the upload; Taiga names the attachment after it. */
  name: string;
  description: string;
}

// ---- Tickets (`taigent tickets`) --------------------------------------------------------------------

/** A user story assigned to someone, open or closed, with what Taiga embeds in list responses (`*_extra_info`). */
export interface TaigaAssignedStory {
  id: number;
  ref: number;
  /** OCC version, for a later edit (`editStory`). */
  version: number;
  subject: string;
  status: string;
  isClosed: boolean;
  project: { id: number; slug: string; name: string };
  /** User ids of every assignee (`assigned_users`). */
  assignedUsers: number[];
  /** Due day (YYYY-MM-DD, a plain date without time), or null. */
  dueDate: string | null;
  /**
   * When Taiga closed it (`finish_date`, ISO 8601), or null: open, or closed without a recorded date. Taiga keeps it
   * while it counts the story closed, which it also does when every task of the story is closed whatever the story's
   * status, so a story moved out of Done and back keeps its first closing instant.
   */
  closedAt: string | null;
  /** When it was last saved (`modified_date`, ISO 8601), or null. A drag on the board does not move it. */
  modifiedAt: string | null;
  /** The sprint (milestone) id, null for a story in no sprint. */
  milestone: number | null;
  /** Sum of the points of every role (`total_points`), or null when none is estimated. */
  totalPoints: number | null;
}

/** A task assigned to someone (`GET /tasks?assigned_to=`), with what `taigent status` and `taigent comment` need. */
export interface TaigaAssignedTask {
  id: number;
  ref: number;
  /** OCC version, for a later edit (`editTask`). */
  version: number;
  subject: string;
  status: string;
  isClosed: boolean;
  project: { id: number; slug: string; name: string };
  /** Due day (YYYY-MM-DD, a plain date without time), or null. */
  dueDate: string | null;
}

/**
 * One user story, task or issue as its detail endpoint returns it (`GET /userstories/{id}`, …), with what `taigent show`
 * reports besides the common item fields; fields another type does not have are null or empty.
 */
export interface TaigaItemDetail extends TaigaItem, Record<IssueValueField, number | null> {
  isBlocked: boolean;
  /** Why it is blocked, null when Taiga holds no note. */
  blockedNote: string | null;
  /** The main assignee (`assigned_to`) and, for a story, every assignee (`assigned_users`, which Taiga makes include the main one). */
  assignedTo: number | null;
  assignedUsers: number[];
  /** Due day (YYYY-MM-DD), or null. */
  dueDate: string | null;
  /** The sprint (milestone) id, null when in no sprint. */
  milestone: number | null;
  /** A story's points (`total_points`), null when none is estimated. */
  totalPoints: number | null;
  /** A task's story, null for a task outside any story. */
  userStory: number | null;
  /** The epics a story is linked to (`epics`, which taiga-back embeds in stories; null there when none). */
  epics: { id: number; ref: number; subject: string }[];
}

/** A comment in an item's history (`GET /history/{userstory|task|issue}/{id}`): when, who, and its Markdown text. */
export interface TaigaComment {
  /** `created_at`, ISO 8601. */
  at: string;
  /** The author's username as the entry names them (`user.username`, else `user.name`), null when it names nobody. */
  author: string | null;
  text: string;
}

/** What a project ref is (`GET /resolver?project=&ref=`): an epic, user story, task or issue, and its id. */
export interface TaigaRefTarget {
  type: ItemType;
  id: number;
}

/** What `taigent status` and `taigent comment` change on a task: its status (by id) and/or a comment. */
export interface TaskEdit {
  status?: number;
  /** Taiga records it as a comment in the task's history. */
  comment?: string;
}

/** A user story of a project as `report` and `metrics` read it (`GET /userstories?project=`). */
export interface TaigaStory {
  id: number;
  ref: number;
  /** OCC version, for a later edit (`editStory`, e.g. by `taigent sprint add`). */
  version: number;
  subject: string;
  /** Its status's id, and the status's name and closed flag as the story embeds them. */
  statusId: number | null;
  status: string;
  isClosed: boolean;
  isBlocked: boolean;
  /** The sprint (milestone) id, null for a story in no sprint. */
  milestone: number | null;
  totalPoints: number | null;
  /** User ids of every assignee (`assigned_users`), and the main one (`assigned_to`), which is normally among them. */
  assignedUsers: number[];
  assignedTo: number | null;
  /** Due day (YYYY-MM-DD, a plain date without time), or null. */
  dueDate: string | null;
  /** ISO 8601 instants: created, closed (`finish_date`; null while open) and last modified. */
  createdAt: string | null;
  closedAt: string | null;
  modifiedAt: string | null;
  /** Lowercase tag names (Taiga's [name, color] pairs), e.g. `release:v1-2-0`. */
  tags: string[];
}

/** A task of a project as `metrics` reads it (`GET /tasks?project=`). */
export interface TaigaProjectTask {
  id: number;
  ref: number;
  subject: string;
  /** Its status's id, and the status's name and closed flag as the task embeds them. */
  statusId: number | null;
  status: string;
  isClosed: boolean;
  isBlocked: boolean;
  /** The parent user story and the sprint, null when none. */
  userStory: number | null;
  milestone: number | null;
  assignedTo: number | null;
  /** Due day (YYYY-MM-DD, a plain date without time), or null. */
  dueDate: string | null;
  /** ISO 8601 instants: created, closed (`finished_date`; null while open) and last modified. */
  createdAt: string | null;
  closedAt: string | null;
  modifiedAt: string | null;
}

/** An issue of a project as `metrics` reads it (`GET /issues?project=`). */
export interface TaigaProjectIssue {
  id: number;
  ref: number;
  subject: string;
  /** Its type's id (null when none is set), its status's id, and the status's name and closed flag as the issue embeds them. */
  typeId: number | null;
  statusId: number | null;
  status: string;
  isClosed: boolean;
  assignedTo: number | null;
  /** ISO 8601 instants: created, closed (`finished_date`; null while open) and last modified. */
  createdAt: string | null;
  closedAt: string | null;
  modifiedAt: string | null;
}

/** A sprint (`GET /milestones?project=`): its days, whether it is closed, and its stories' points. */
export interface TaigaMilestone {
  id: number;
  name: string;
  /** First and last day, YYYY-MM-DD. */
  start: string;
  finish: string;
  closed: boolean;
  /** Points of its stories (`total_points`) and of its closed ones (`closed_points`). */
  totalPoints: number;
  closedPoints: number;
}

/** A new sprint (`POST /milestones`, taiga-back MilestoneViewSet); Taiga derives its slug from the name. */
export interface NewMilestone {
  project: number;
  name: string;
  /** First and last day, YYYY-MM-DD. */
  estimated_start: string;
  estimated_finish: string;
}

/** A sprint's counts (`GET /milestones/{id}/stats`): stories closed and tasks whose status is closed. */
export interface TaigaMilestoneStats {
  totalStories: number;
  doneStories: number;
  totalTasks: number;
  doneTasks: number;
}

/** A status of one project's epics, user stories, tasks or issues (`GET /userstory-statuses?project=`, …), e.g. `Done` with `is_closed`. */
export interface TaigaStatus {
  id: number;
  name: string;
  slug: string;
  isClosed: boolean;
}

/** A status in an item's history: its id and its name when the change was recorded. */
export interface TaigaHistoryStatus {
  id: number;
  name: string | null;
}

/**
 * One change of a user story, task or issue (`GET /history/{userstory|task|issue}/{id}`; taiga-back's
 * HistoryEntrySerializer, type 1 "change"): when, and what it changed among the fields `metrics` reads, each null
 * (false) when the change left it alone. Taiga takes the before and after values from the entry's `diff` (raw ids)
 * and the status names from its `values_diff`.
 */
export interface TaigaHistoryEntry {
  /** When (`created_at`, ISO 8601). */
  at: string;
  /** The status before and after (null: none). */
  status: { from: TaigaHistoryStatus | null; to: TaigaHistoryStatus | null } | null;
  /** The sprint (milestone) id before and after (null: in no sprint). */
  milestone: { from: number | null; to: number | null } | null;
  /** Whether it changed the description (its text is not kept: only the edit counts). */
  description: boolean;
  /** The comment saved with it (trimmed); null when none, or deleted. A comment alone is an entry too. */
  comment: string | null;
  /** The id of the user who made it (`user.pk`), null when Taiga sends none. */
  user: number | null;
}

/**
 * What `taigent status`, `taigent comment` and `taigent due` change on a story: its status (by id), due date and/or a
 * comment; `taigent sprint add` its sprint (milestone id).
 */
export interface StoryEdit {
  status?: number;
  milestone?: number;
  /** YYYY-MM-DD (`due_date`). */
  dueDate?: string;
  /** Taiga records it as a comment in the story's history. */
  comment?: string;
}

function parseAssignedStory(raw: unknown): TaigaAssignedStory {
  const what = 'user story';
  const r = record(raw, what);
  const project = record(r.project_extra_info, `${what}.project_extra_info`);
  const status = record(r.status_extra_info, `${what}.status_extra_info`);
  return {
    id: field(r, 'id', 'number', what),
    ref: field(r, 'ref', 'number', what),
    version: field(r, 'version', 'number', what),
    subject: field(r, 'subject', 'string', what),
    status: field(status, 'name', 'string', `${what} status`),
    isClosed: field(r, 'is_closed', 'boolean', what),
    project: {
      id: field(project, 'id', 'number', `${what} project`),
      slug: field(project, 'slug', 'string', `${what} project`),
      name: field(project, 'name', 'string', `${what} project`),
    },
    assignedUsers: list(r.assigned_users ?? [], `${what}.assigned_users`).filter((id): id is number => typeof id === 'number'),
    dueDate: typeof r.due_date === 'string' ? r.due_date : null,
    closedAt: typeof r.finish_date === 'string' ? r.finish_date : null,
    modifiedAt: typeof r.modified_date === 'string' ? r.modified_date : null,
    milestone: typeof r.milestone === 'number' ? r.milestone : null,
    totalPoints: typeof r.total_points === 'number' ? r.total_points : null,
  };
}

function parseAssignedTask(raw: unknown): TaigaAssignedTask {
  const what = 'task';
  const r = record(raw, what);
  const project = record(r.project_extra_info, `${what}.project_extra_info`);
  return {
    id: field(r, 'id', 'number', what),
    ref: field(r, 'ref', 'number', what),
    version: field(r, 'version', 'number', what),
    subject: field(r, 'subject', 'string', what),
    status: field(record(r.status_extra_info, `${what}.status_extra_info`), 'name', 'string', `${what} status`),
    isClosed: field(r, 'is_closed', 'boolean', what),
    project: {
      id: field(project, 'id', 'number', `${what} project`),
      slug: field(project, 'slug', 'string', `${what} project`),
      name: field(project, 'name', 'string', `${what} project`),
    },
    dueDate: typeof r.due_date === 'string' ? r.due_date : null,
  };
}

function parseItemDetail(type: ItemType, raw: unknown): TaigaItemDetail {
  const { what } = TAIGA_ITEM[type];
  const item = parseItem(raw, what);
  const r = record(raw, what);
  const id = (name: string) => (typeof r[name] === 'number' ? (r[name] as number) : null);
  const epics = list(r.epics ?? [], `${what}.epics`).map((epic) => {
    const x = record(epic, `${what} epic`);
    return { id: field<number>(x, 'id', 'number', `${what} epic`), ref: field<number>(x, 'ref', 'number', `${what} epic`), subject: field<string>(x, 'subject', 'string', `${what} epic`) };
  });
  return {
    ...item,
    isBlocked: r.is_blocked === true,
    blockedNote: typeof r.blocked_note === 'string' && r.blocked_note.trim() !== '' ? r.blocked_note : null,
    assignedTo: id('assigned_to'),
    assignedUsers: list(r.assigned_users ?? [], `${what}.assigned_users`).filter((user): user is number => typeof user === 'number'),
    dueDate: typeof r.due_date === 'string' ? r.due_date : null,
    milestone: id('milestone'),
    totalPoints: id('total_points'),
    userStory: id('user_story'),
    epics,
    type: id('type'),
    severity: id('severity'),
    priority: id('priority'),
  };
}

function parseComment(raw: unknown): TaigaComment | undefined {
  const what = 'history entry';
  const r = record(raw, what);
  if (typeof r.comment !== 'string' || r.comment.trim() === '' || r.delete_comment_date != null) return undefined;
  const user = isRecord(r.user) ? r.user : {};
  const author = typeof user.username === 'string' ? user.username : typeof user.name === 'string' ? user.name : null;
  return { at: field(r, 'created_at', 'string', what), author, text: r.comment };
}

function parseStory(raw: unknown): TaigaStory {
  const what = 'user story';
  const r = record(raw, what);
  return {
    id: field(r, 'id', 'number', what),
    ref: field(r, 'ref', 'number', what),
    version: field(r, 'version', 'number', what),
    subject: field(r, 'subject', 'string', what),
    statusId: typeof r.status === 'number' ? r.status : null,
    status: field(record(r.status_extra_info, `${what}.status_extra_info`), 'name', 'string', `${what} status`),
    isClosed: field(r, 'is_closed', 'boolean', what),
    isBlocked: r.is_blocked === true,
    milestone: typeof r.milestone === 'number' ? r.milestone : null,
    totalPoints: typeof r.total_points === 'number' ? r.total_points : null,
    assignedUsers: list(r.assigned_users ?? [], `${what}.assigned_users`).filter((id): id is number => typeof id === 'number'),
    assignedTo: typeof r.assigned_to === 'number' ? r.assigned_to : null,
    dueDate: typeof r.due_date === 'string' ? r.due_date : null,
    createdAt: typeof r.created_date === 'string' ? r.created_date : null,
    closedAt: typeof r.finish_date === 'string' ? r.finish_date : null,
    modifiedAt: typeof r.modified_date === 'string' ? r.modified_date : null,
    tags: Array.isArray(r.tags) ? r.tags.map((tag) => String(Array.isArray(tag) ? tag[0] : tag)) : [],
  };
}

function parseProjectTask(raw: unknown): TaigaProjectTask {
  const what = 'task';
  const r = record(raw, what);
  return {
    id: field(r, 'id', 'number', what),
    ref: field(r, 'ref', 'number', what),
    subject: field(r, 'subject', 'string', what),
    statusId: typeof r.status === 'number' ? r.status : null,
    status: field(record(r.status_extra_info, `${what}.status_extra_info`), 'name', 'string', `${what} status`),
    isClosed: field(r, 'is_closed', 'boolean', what),
    isBlocked: r.is_blocked === true,
    userStory: typeof r.user_story === 'number' ? r.user_story : null,
    milestone: typeof r.milestone === 'number' ? r.milestone : null,
    assignedTo: typeof r.assigned_to === 'number' ? r.assigned_to : null,
    dueDate: typeof r.due_date === 'string' ? r.due_date : null,
    createdAt: typeof r.created_date === 'string' ? r.created_date : null,
    closedAt: typeof r.finished_date === 'string' ? r.finished_date : null,
    modifiedAt: typeof r.modified_date === 'string' ? r.modified_date : null,
  };
}

function parseProjectIssue(raw: unknown): TaigaProjectIssue {
  const what = 'issue';
  const r = record(raw, what);
  return {
    id: field(r, 'id', 'number', what),
    ref: field(r, 'ref', 'number', what),
    subject: field(r, 'subject', 'string', what),
    typeId: typeof r.type === 'number' ? r.type : null,
    statusId: typeof r.status === 'number' ? r.status : null,
    status: field(record(r.status_extra_info, `${what}.status_extra_info`), 'name', 'string', `${what} status`),
    isClosed: field(r, 'is_closed', 'boolean', what),
    assignedTo: typeof r.assigned_to === 'number' ? r.assigned_to : null,
    createdAt: typeof r.created_date === 'string' ? r.created_date : null,
    closedAt: typeof r.finished_date === 'string' ? r.finished_date : null,
    modifiedAt: typeof r.modified_date === 'string' ? r.modified_date : null,
  };
}

function parseMilestone(raw: unknown): TaigaMilestone {
  const what = 'milestone';
  const r = record(raw, what);
  return {
    id: field(r, 'id', 'number', what),
    name: field(r, 'name', 'string', what),
    start: field(r, 'estimated_start', 'string', what),
    finish: field(r, 'estimated_finish', 'string', what),
    closed: r.closed === true,
    totalPoints: typeof r.total_points === 'number' ? r.total_points : 0,
    closedPoints: typeof r.closed_points === 'number' ? r.closed_points : 0,
  };
}

/** `[before, after]` of one field of a history entry's `diff` or `values_diff`, undefined when the entry has none. */
function historyPair(raw: unknown, name: string): [unknown, unknown] | undefined {
  const pair = isRecord(raw) ? raw[name] : undefined;
  return Array.isArray(pair) && pair.length === 2 ? [pair[0], pair[1]] : undefined;
}

const historyId = (value: unknown) => (typeof value === 'number' ? value : null);

function parseHistoryEntry(raw: unknown): TaigaHistoryEntry {
  const what = 'history entry';
  const r = record(raw, what);
  const status = historyPair(r.diff, 'status');
  const statusNames = historyPair(r.values_diff, 'status');
  const statusAt = (index: 0 | 1): TaigaHistoryStatus | null => {
    const id = historyId(status![index]);
    const name = statusNames?.[index];
    return id === null ? null : { id, name: typeof name === 'string' ? name : null };
  };
  const milestone = historyPair(r.diff, 'milestone');
  const comment = typeof r.comment === 'string' && r.delete_comment_date == null ? r.comment.trim() : '';
  const user = isRecord(r.user) && typeof r.user.pk === 'number' ? r.user.pk : null;
  return {
    at: field(r, 'created_at', 'string', what),
    status: status ? { from: statusAt(0), to: statusAt(1) } : null,
    milestone: milestone ? { from: historyId(milestone[0]), to: historyId(milestone[1]) } : null,
    description: historyPair(r.diff, 'description') !== undefined,
    comment: comment === '' ? null : comment,
    user,
  };
}

function record(raw: unknown, what: string): Record<string, unknown> {
  if (!isRecord(raw)) throw new TaigaError(`unexpected Taiga response: ${what} is not an object`);
  return raw;
}

function list(raw: unknown, what: string): unknown[] {
  if (!Array.isArray(raw)) throw new TaigaError(`unexpected Taiga response: ${what} is not an array`);
  return raw;
}

function parseModules(raw: Record<string, unknown>): Record<ModuleFlag, boolean> {
  return Object.fromEntries(MODULE_FLAGS.map((flag) => [flag, raw[flag] === true])) as Record<ModuleFlag, boolean>;
}

function parseCustomAttribute(raw: unknown): TaigaCustomAttribute {
  const r = record(raw, 'custom attribute');
  return { id: field(r, 'id', 'number', 'custom attribute'), name: field(r, 'name', 'string', 'custom attribute') };
}

/** `<epic|userstory|task>_custom_attributes` of a project detail object. */
function parseCustomAttributes(r: Record<string, unknown>): Record<ItemType, TaigaCustomAttribute[]> {
  const byType = ITEM_TYPES.map((type) => {
    const { attributes, what } = TAIGA_ITEM[type];
    return [type, list(r[`${attributes}_custom_attributes`] ?? [], `${what} custom attributes`).map(parseCustomAttribute)];
  });
  return Object.fromEntries(byType) as Record<ItemType, TaigaCustomAttribute[]>;
}

function parseAttributeValues(raw: unknown): TaigaAttributeValues {
  const r = record(raw, 'custom attributes values');
  return { values: record(r.attributes_values ?? {}, 'attributes_values'), version: field(r, 'version', 'number', 'custom attributes values') };
}

function parseProjectDetail(raw: unknown): TaigaProjectDetail {
  const r = record(raw, 'project');
  const tagsColors: Record<string, string | null> = {};
  // Taiga serializes tags_colors as an object; accept [name, color] pairs too.
  const rawColors = r.tags_colors ?? {};
  for (const [tag, color] of Array.isArray(rawColors) ? (rawColors as [string, unknown][]) : Object.entries(record(rawColors, 'tags_colors'))) {
    tagsColors[tag] = typeof color === 'string' && color !== '' ? color : null;
  }
  return {
    id: field(r, 'id', 'number', 'project'),
    slug: field(r, 'slug', 'string', 'project'),
    name: field(r, 'name', 'string', 'project'),
    iAmAdmin: r.i_am_admin === true,
    modules: parseModules(r),
    tagsColors,
    roles: list(r.roles ?? [], 'project roles').map((role) => {
      const x = record(role, 'role');
      return { id: field(x, 'id', 'number', 'role'), name: field(x, 'name', 'string', 'role'), slug: field(x, 'slug', 'string', 'role'), computable: x.computable !== false };
    }),
    members: list(r.members ?? [], 'project members').map((member) => {
      const x = record(member, 'member');
      return { id: field(x, 'id', 'number', 'member'), username: field(x, 'username', 'string', 'member') };
    }),
    customAttributes: parseCustomAttributes(r),
    points: list(r.points ?? [], 'project points').map((point) => {
      const x = record(point, 'points value');
      return { id: field(x, 'id', 'number', 'points value'), name: field(x, 'name', 'string', 'points value'), value: typeof x.value === 'number' ? x.value : null };
    }),
    statuses: {
      story: list(r.us_statuses ?? [], 'user story statuses').map((status) => parseStatus(status, 'user story status')),
      task: list(r.task_statuses ?? [], 'task statuses').map((status) => parseStatus(status, 'task status')),
    },
  };
}

function parseStatus(raw: unknown, what: string): TaigaStatus {
  const r = record(raw, what);
  return {
    id: field(r, 'id', 'number', what),
    name: field(r, 'name', 'string', what),
    slug: field(r, 'slug', 'string', what),
    isClosed: field(r, 'is_closed', 'boolean', what),
  };
}

function parseMembership(raw: unknown): TaigaMembership {
  const r = record(raw, 'membership');
  return {
    id: field(r, 'id', 'number', 'membership'),
    role: field(r, 'role', 'number', 'membership'),
    user: typeof r.user === 'number' ? r.user : null,
    email: typeof r.email === 'string' ? r.email : null,
    userEmail: typeof r.user_email === 'string' ? r.user_email : null,
  };
}

function parseWikiPage(raw: unknown): TaigaWikiPage {
  const page = record(raw, 'wiki page');
  return {
    id: field(page, 'id', 'number', 'wiki page'),
    slug: field(page, 'slug', 'string', 'wiki page'),
    content: field(page, 'content', 'string', 'wiki page'),
    version: field(page, 'version', 'number', 'wiki page'),
  };
}

function parseAttachment(raw: unknown): TaigaAttachment {
  const attachment = record(raw, 'attachment');
  return {
    id: field(attachment, 'id', 'number', 'attachment'),
    objectId: field(attachment, 'object_id', 'number', 'attachment'),
    name: field(attachment, 'name', 'string', 'attachment'),
    size: field(attachment, 'size', 'number', 'attachment'),
    sha1: field(attachment, 'sha1', 'string', 'attachment'),
    url: typeof attachment.url === 'string' ? attachment.url : null,
    description: typeof attachment.description === 'string' ? attachment.description : '',
  };
}

export class TaigaClient {
  readonly apiUrl: string;
  readonly #credentials: TaigaConnectOptions['credentials'];
  readonly #authorizer: TaigaAuthorizer | undefined;
  readonly #retryUnitMs: number;
  #token: string | undefined;
  #refresh: string | undefined;
  readonly #secrets: Secrets;

  private constructor(options: TaigaConnectOptions) {
    this.apiUrl = options.apiUrl.replace(/\/+$/, '');
    this.#credentials = options.credentials;
    this.#authorizer = options.authorizer;
    this.#retryUnitMs = options.retryUnitMs ?? 1000;
    this.#secrets = options.secrets ?? new Secrets();
    if (options.credentials) this.#secrets.add(options.credentials.password);
    if (options.token) this.#setTokens(options.token, undefined);
  }

  /** Uses `authorizer`, or `token` as-is, or logs in with `credentials` (`POST /auth`, type `normal`). */
  static async connect(options: TaigaConnectOptions): Promise<TaigaClient> {
    const client = new TaigaClient(options);
    if (client.#authorizer === undefined && client.#token === undefined) {
      if (!client.#credentials) throw new TypeError('TaigaClient.connect needs an authorizer, a token or credentials');
      await client.#login();
    }
    return client;
  }

  /** `POST /auth` with a username/password: the token pair to store for `taigent login`. Keeps nothing. */
  static async login(options: { apiUrl: string; credentials: { username: string; password: string }; secrets?: Secrets }): Promise<TaigaTokenPair> {
    const client = new TaigaClient(options);
    await client.#login();
    return client.#tokenPair('login');
  }

  /**
   * `POST /auth/refresh`: the next token pair of a stored login. Taiga rotates refresh tokens, so the one passed in
   * is spent. An expired or revoked one is a TaigaAuthError of kind `login`.
   */
  static async refresh(options: { apiUrl: string; refreshToken: string; secrets?: Secrets }): Promise<TaigaTokenPair> {
    const client = new TaigaClient(options);
    client.#secrets.add(options.refreshToken);
    let raw: unknown;
    try {
      raw = await client.#request('POST', '/auth/refresh', { body: { refresh: options.refreshToken }, reauthenticate: false });
    } catch (error) {
      if (error instanceof TaigaError && (error.status === 400 || error.status === 401)) {
        throw new TaigaAuthError('login', `the stored login to ${client.apiUrl} has expired or was revoked: ${error.message}`, error.status);
      }
      throw error;
    }
    client.#adoptTokens(raw, 'token refresh');
    return client.#tokenPair('token refresh');
  }

  #tokenPair(what: string): TaigaTokenPair {
    if (this.#refresh === undefined) {
      throw new TaigaError(`${what} at ${this.apiUrl} returned no refresh token (Taiga 6.3 or later is needed)`);
    }
    return { accessToken: this.#token!, refreshToken: this.#refresh };
  }

  #setTokens(token: string, refresh: string | undefined): void {
    this.#token = token;
    this.#refresh = refresh;
    this.#secrets.add(token);
    if (refresh !== undefined) this.#secrets.add(refresh);
  }

  /** Takes `auth_token`/`refresh` from a `/auth` or `/auth/refresh` response. */
  #adoptTokens(raw: unknown, what: string): void {
    if (!isRecord(raw) || typeof raw.auth_token !== 'string') {
      throw new TaigaError(`${what} at ${this.apiUrl} failed: response has no auth_token`);
    }
    this.#setTokens(raw.auth_token, typeof raw.refresh === 'string' ? raw.refresh : undefined);
  }

  async #login(): Promise<void> {
    const { username, password } = this.#credentials!;
    let auth: unknown;
    try {
      auth = await this.#request('POST', '/auth', { body: { type: 'normal', username, password }, reauthenticate: false });
    } catch (error) {
      // Taiga refuses bad credentials with 401 (400 in older versions); anything else is not about them.
      if (error instanceof TaigaError && (error.status === 400 || error.status === 401)) {
        throw new TaigaAuthError('password', `login to ${this.apiUrl} failed: ${error.message}`, error.status);
      }
      throw error;
    }
    this.#adoptTokens(auth, 'login');
  }

  /** After a 401: refresh the token (`POST /auth/refresh`), else log in again. False when neither is possible. */
  async #renewToken(): Promise<boolean> {
    if (this.#refresh !== undefined) {
      try {
        const raw = await this.#request('POST', '/auth/refresh', { body: { refresh: this.#refresh }, reauthenticate: false });
        this.#adoptTokens(raw, 'token refresh');
        return true;
      } catch (error) {
        // An expired or revoked refresh token: fall back to logging in again.
        if (!(error instanceof TaigaError) || error.status === undefined || !this.#credentials) throw error;
      }
    }
    if (!this.#credentials) return false;
    await this.#login();
    return true;
  }

  /** Project detail by slug; TaigaError 404 when no project with that slug is visible to the user. */
  async getProjectBySlug(slug: string): Promise<TaigaProjectDetail> {
    const project = await this.findProjectBySlug(slug);
    if (!project) throw new TaigaError(`project "${slug}" not found on ${this.apiUrl} (or not visible to this user)`, 404);
    return project;
  }

  /** The projects `userId` is a member of (`GET /projects?member=`), in Taiga's order, with the caller's admin right. */
  async listMemberProjects(userId: number): Promise<TaigaProjectSummary[]> {
    const raw = await this.#request('GET', '/projects', { query: { member: userId } });
    return parseList(raw, 'project', (project) => {
      const r = record(project, 'project');
      return { id: field<number>(r, 'id', 'number', 'project'), slug: field<string>(r, 'slug', 'string', 'project'), name: field<string>(r, 'name', 'string', 'project'), iAmAdmin: r.i_am_admin === true };
    });
  }

  /** All items of one type in a project, unfiltered: every `src:` tag is needed to find orphans. */
  listItems(type: 'task', projectId: number): Promise<TaigaTask[]>;
  listItems(type: 'issue', projectId: number): Promise<TaigaIssue[]>;
  listItems(type: ItemType, projectId: number): Promise<TaigaItem[]>;
  async listItems(type: ItemType, projectId: number): Promise<TaigaItem[]> {
    const raw = await this.#request('GET', `/${TAIGA_ITEM[type].collection}`, { query: { project: projectId } });
    return parseList(raw, TAIGA_ITEM[type].what, (item) => parseItemOf(type, item));
  }

  /** One item, as Taiga's detail endpoint returns it (with its description, which lists leave out). */
  getItem(type: 'task', id: number): Promise<TaigaTask>;
  getItem(type: 'issue', id: number): Promise<TaigaIssue>;
  getItem(type: ItemType, id: number): Promise<TaigaItem>;
  async getItem(type: ItemType, id: number): Promise<TaigaItem> {
    return parseItemOf(type, await this.#request('GET', `/${TAIGA_ITEM[type].collection}/${id}`));
  }

  /** One user story, task or issue with what its detail endpoint adds for `taigent show` (assignees, sprint, epics, …). */
  async getItemDetail(type: ItemType, id: number): Promise<TaigaItemDetail> {
    return parseItemDetail(type, await this.#request('GET', `/${TAIGA_ITEM[type].collection}/${id}`));
  }

  /**
   * What ref `ref` of project `slug` is (`GET /resolver?project=&ref=`; taiga-back `ResolverViewSet.list` looks it up
   * among the epics, then the user stories, tasks and issues, and answers the first match's key: `epic`, `us`, `task`
   * or `issue`), or undefined when no item of the project has it.
   */
  async resolveRef(slug: string, ref: number): Promise<TaigaRefTarget | undefined> {
    const r = record(await this.#request('GET', '/resolver', { query: { project: slug, ref } }), 'resolver');
    const keys: [string, ItemType][] = [['epic', 'epic'], ['us', 'story'], ['task', 'task'], ['issue', 'issue']];
    for (const [key, type] of keys) if (typeof r[key] === 'number') return { type, id: r[key] as number };
    return undefined;
  }

  /** The tasks of one user story (`GET /tasks?user_story=`), in Taiga's order. */
  async listStoryTasks(storyId: number): Promise<TaigaProjectTask[]> {
    const { collection, what } = TAIGA_ITEM.task;
    return parseList(await this.#request('GET', `/${collection}`, { query: { user_story: storyId } }), what, parseProjectTask);
  }

  /**
   * `items` (read by `listItems`) with the description of each `wanted` one that has none, read from its detail,
   * TAIGA_CONCURRENCY at a time; the other items are left as they are.
   */
  async describeItems<T extends TaigaItem>(type: ItemType, items: readonly T[], wanted: (item: T) => boolean): Promise<T[]> {
    const missing = items.filter((item) => item.description === undefined && wanted(item));
    const details = await mapLimited(missing, TAIGA_CONCURRENCY, (item) => this.getItem(type, item.id));
    const descriptions = new Map<number, string>();
    for (const detail of details) {
      if (detail.description === undefined) throw new TaigaError(`unexpected Taiga response: ${TAIGA_ITEM[type].what} #${detail.ref} has no description`);
      descriptions.set(detail.id, detail.description);
    }
    return items.map((item) => (descriptions.has(item.id) ? { ...item, description: descriptions.get(item.id)! } : item));
  }

  /** The issue types, severities or priorities a project defines, in Taiga's order. */
  async listIssueValues(valueField: IssueValueField, projectId: number): Promise<TaigaIssueValue[]> {
    const { collection, what } = TAIGA_ISSUE_VALUES[valueField];
    const raw = await this.#request('GET', `/${collection}`, { query: { project: projectId } });
    return parseList(raw, what, (value) => {
      const r = record(value, what);
      return { id: field<number>(r, 'id', 'number', what), name: field<string>(r, 'name', 'string', what) };
    });
  }

  async createItem(type: ItemType, item: NewItem): Promise<TaigaItem> {
    return parseItemOf(type, await this.#request('POST', `/${TAIGA_ITEM[type].collection}`, { body: item }));
  }

  /** Ids of the user stories linked to an epic (`GET /epics/{id}/related_userstories`). */
  async listEpicUserStories(epicId: number): Promise<number[]> {
    const raw = await this.#request('GET', `/epics/${epicId}/related_userstories`);
    return parseList(raw, 'related user story', (link) => field<number>(isRecord(link) ? link : {}, 'user_story', 'number', 'related user story'));
  }

  /** Links a user story to an epic. The broken MCP `linkStoryToEpic` PATCHes the story instead. */
  async linkEpicUserStory(epicId: number, userStoryId: number): Promise<void> {
    await this.#request('POST', `/epics/${epicId}/related_userstories`, { body: { epic: epicId, user_story: userStoryId } });
  }

  async updateItem(type: ItemType, id: number, patch: ItemPatch, version: number): Promise<TaigaItem> {
    return parseItemOf(type, await this.#patch(`/${TAIGA_ITEM[type].collection}/${id}`, patch, version));
  }

  /** Custom attribute values of an item (Taiga creates the values object together with the item). */
  async getAttributeValues(type: ItemType, itemId: number): Promise<TaigaAttributeValues> {
    return parseAttributeValues(await this.#request('GET', `/${TAIGA_ITEM[type].collection}/custom-attributes-values/${itemId}`));
  }

  /** Replaces all values of an item (attribute id → value), with the values object's `version` (OCC). */
  async updateAttributeValues(type: ItemType, itemId: number, values: Record<string, unknown>, version: number): Promise<TaigaAttributeValues> {
    const path = `/${TAIGA_ITEM[type].collection}/custom-attributes-values/${itemId}`;
    return parseAttributeValues(await this.#patch(path, { attributes_values: values }, version));
  }

  /** PATCH with the object's `version` (OCC); a stale version becomes a TaigaConflictError. */
  async #patch(path: string, patch: Record<string, unknown>, version: number): Promise<unknown> {
    try {
      return await this.#request('PATCH', path, { body: { ...patch, version } });
    } catch (error) {
      // taiga-back answers 400 {"version": "..."} for a stale or invalid version.
      if (error instanceof TaigaError && error.status === 400 && /"version"\s*:/.test(error.message)) {
        throw new TaigaConflictError(`version ${version} is stale: the item was changed on Taiga meanwhile`);
      }
      throw error;
    }
  }

  // ---- Bootstrap: user, templates, project configuration, memberships, wiki ----------------------

  /** The authenticated user (`GET /users/me`). */
  async getMe(): Promise<TaigaUser> {
    const raw = record(await this.#request('GET', '/users/me'), 'user');
    return {
      id: field(raw, 'id', 'number', 'user'),
      username: field(raw, 'username', 'string', 'user'),
      email: typeof raw.email === 'string' ? raw.email : null,
    };
  }

  /**
   * An application token for the logged-in user (`POST /application-tokens/authorize`, then `validate`). It never
   * expires; Taiga keeps one per user and application and hands the same one out until it is deleted.
   */
  async createApplicationToken(applicationId: string): Promise<string> {
    const state = randomUUID();
    let authorized: Record<string, unknown>;
    try {
      authorized = record(await this.#request('POST', '/application-tokens/authorize', { body: { application: applicationId, state } }), 'application authorization');
    } catch (error) {
      if (error instanceof TaigaError && error.status === 404) {
        throw new TaigaError(`application "${applicationId}" not found on ${this.apiUrl}: ask the instance admin for the Application id`, 404);
      }
      throw error;
    }
    const authCode = field<string>(authorized, 'auth_code', 'string', 'application authorization');
    const body = { application: applicationId, auth_code: authCode, state };
    const token = field<string>(record(await this.#request('POST', '/application-tokens/validate', { body }), 'application token'), 'token', 'string', 'application token');
    this.#secrets.add(token);
    return token;
  }

  /** Deletes the user's application tokens of one application (`DELETE /application-tokens/{id}`); returns how many. */
  async deleteApplicationTokens(applicationId: string): Promise<number> {
    const tokens = list(await this.#request('GET', '/application-tokens', { query: { application: applicationId } }), 'application token list');
    for (const token of tokens) {
      await this.#request('DELETE', `/application-tokens/${field<number>(record(token, 'application token'), 'id', 'number', 'application token')}`);
    }
    return tokens.length;
  }

  /** Every user story assigned to `userId`, open and closed, in every project the user sees or in `projectId` only. */
  async listAssignedStories(userId: number, projectId?: number): Promise<TaigaAssignedStory[]> {
    const query: Record<string, string | number> = { assigned_users: userId };
    if (projectId !== undefined) query.project = projectId;
    const { collection, what } = TAIGA_ITEM.story;
    return parseList(await this.#request('GET', `/${collection}`, { query }), what, parseAssignedStory);
  }

  /** Every task of project `projectId` assigned to `userId` (`GET /tasks?assigned_to=&project=`), open and closed. */
  async listAssignedTasks(userId: number, projectId: number): Promise<TaigaAssignedTask[]> {
    const { collection, what } = TAIGA_ITEM.task;
    return parseList(await this.#request('GET', `/${collection}`, { query: { assigned_to: userId, project: projectId } }), what, parseAssignedTask);
  }

  /** The statuses of a project's epics, user stories, tasks or issues (`GET /userstory-statuses?project=`, …), in Taiga's order. */
  async listStatuses(type: ItemType, projectId: number): Promise<TaigaStatus[]> {
    const what = `${TAIGA_ITEM[type].what} status`;
    const raw = await this.#request('GET', `/${TAIGA_ITEM[type].attributes}-statuses`, { query: { project: projectId } });
    return parseList(raw, what, (item) => parseStatus(item, what));
  }

  /** Every user story of a project, open and closed, with its sprint, block flag, points, assignees and dates. */
  async listStories(projectId: number): Promise<TaigaStory[]> {
    const { collection, what } = TAIGA_ITEM.story;
    return parseList(await this.#request('GET', `/${collection}`, { query: { project: projectId } }), what, parseStory);
  }

  /** Every task of a project, open and closed, with its status, assignee, sprint, block flag and dates. */
  async listProjectTasks(projectId: number): Promise<TaigaProjectTask[]> {
    const { collection, what } = TAIGA_ITEM.task;
    return parseList(await this.#request('GET', `/${collection}`, { query: { project: projectId } }), what, parseProjectTask);
  }

  /** Every issue of a project, open and closed, with its type, status, assignee and dates. */
  async listProjectIssues(projectId: number): Promise<TaigaProjectIssue[]> {
    const { collection, what } = TAIGA_ITEM.issue;
    return parseList(await this.#request('GET', `/${collection}`, { query: { project: projectId } }), what, parseProjectIssue);
  }

  /** The changes of one item (`GET /history/userstory/{id}`, …), oldest first; Taiga sends them newest first. */
  async listHistory(type: ItemType, id: number): Promise<TaigaHistoryEntry[]> {
    const entries = parseList(await this.#request('GET', `/history/${TAIGA_ITEM[type].attributes}/${id}`), 'history entry', parseHistoryEntry);
    return entries.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  }

  /** The comments of one item's history that are not deleted, oldest first (`GET /history/userstory/{id}`, …). */
  async listComments(type: ItemType, id: number): Promise<TaigaComment[]> {
    const comments = parseList(await this.#request('GET', `/history/${TAIGA_ITEM[type].attributes}/${id}`), 'history entry', parseComment);
    return comments.filter((comment) => comment !== undefined).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  }

  /** Every sprint of a project, open and closed, in Taiga's order. */
  async listMilestones(projectId: number): Promise<TaigaMilestone[]> {
    return parseList(await this.#request('GET', '/milestones', { query: { project: projectId } }), 'milestone', parseMilestone);
  }

  /** Creates a sprint (`POST /milestones`); only `taigent sprint create` writes sprints. */
  async createMilestone(milestone: NewMilestone): Promise<TaigaMilestone> {
    return parseMilestone(await this.#request('POST', '/milestones', { body: milestone }));
  }

  async getMilestoneStats(milestoneId: number): Promise<TaigaMilestoneStats> {
    const what = 'milestone stats';
    const r = record(await this.#request('GET', `/milestones/${milestoneId}/stats`), what);
    return {
      totalStories: field(r, 'total_userstories', 'number', what),
      doneStories: field(r, 'completed_userstories', 'number', what),
      totalTasks: field(r, 'total_tasks', 'number', what),
      doneTasks: field(r, 'completed_tasks', 'number', what),
    };
  }

  /** Changes a story's status, sprint and/or due date and/or adds a comment (`PATCH /userstories/{id}` with its `version`, OCC). */
  async editStory(id: number, { dueDate, ...edit }: StoryEdit, version: number): Promise<void> {
    await this.#patch(`/${TAIGA_ITEM.story.collection}/${id}`, { ...edit, ...(dueDate === undefined ? {} : { due_date: dueDate }) }, version);
  }

  /** Changes a task's status and/or adds a comment (`PATCH /tasks/{id}` with its `version`, OCC). */
  async editTask(id: number, edit: TaskEdit, version: number): Promise<void> {
    await this.#patch(`/${TAIGA_ITEM.task.collection}/${id}`, { ...edit }, version);
  }

  async listProjectTemplates(): Promise<TaigaProjectTemplate[]> {
    return list(await this.#request('GET', '/project-templates'), 'project template list').map((item) => {
      const raw = record(item, 'project template');
      return {
        id: field(raw, 'id', 'number', 'project template'),
        name: field(raw, 'name', 'string', 'project template'),
        slug: field(raw, 'slug', 'string', 'project template'),
        modules: parseModules(raw),
        roles: list(raw.roles ?? [], 'project template roles').map((role) => {
          const r = record(role, 'role');
          return { name: field(r, 'name', 'string', 'role'), slug: field(r, 'slug', 'string', 'role') };
        }),
      };
    });
  }

  /** Project detail by slug, or undefined when no project with that slug is visible to the user. */
  async findProjectBySlug(slug: string): Promise<TaigaProjectDetail | undefined> {
    const raw = await this.#find('GET', '/projects/by_slug', { query: { slug } });
    return raw === undefined ? undefined : parseProjectDetail(raw);
  }

  /**
   * Whether a project the user cannot see has `slug`. `by_slug` answers 404 both for a free slug and for a private
   * project the user is not a member of; `GET /resolver?project=<slug>` answers 403 for the latter (taiga-back
   * `ResolverViewSet.list` looks the slug up unfiltered, then checks `view_project`) and 404 for a free slug.
   */
  async isSlugTakenByInvisibleProject(slug: string): Promise<boolean> {
    try {
      await this.#request('GET', '/resolver', { query: { project: slug } });
      return false;
    } catch (error) {
      if (error instanceof TaigaError && error.status === 403) return true;
      if (error instanceof TaigaError && error.status === 404) return false;
      throw error;
    }
  }

  /** Project detail by id, or undefined when it does not exist or is not visible. */
  async findProject(id: number): Promise<TaigaProjectDetail | undefined> {
    const raw = await this.#find('GET', `/projects/${id}`);
    return raw === undefined ? undefined : parseProjectDetail(raw);
  }

  /** `POST /projects`; Taiga derives the slug from the name (it is read-only). */
  async createProject(project: NewProject): Promise<TaigaProjectDetail> {
    return parseProjectDetail(await this.#request('POST', '/projects', { body: project }));
  }

  /** Enables/disables modules (`PATCH /projects/{id}`). */
  async updateProjectModules(projectId: number, modules: Partial<Record<ModuleFlag, boolean>>): Promise<TaigaProjectDetail> {
    return parseProjectDetail(await this.#request('PATCH', `/projects/${projectId}`, { body: modules }));
  }

  async createTag(projectId: number, tag: string, color: string): Promise<void> {
    await this.#request('POST', `/projects/${projectId}/create_tag`, { body: { tag, color } });
  }

  async setTagColor(projectId: number, tag: string, color: string): Promise<void> {
    await this.#request('POST', `/projects/${projectId}/edit_tag`, { body: { from_tag: tag, color } });
  }

  async createCustomAttribute(type: ItemType, attribute: NewCustomAttribute): Promise<TaigaCustomAttribute> {
    return parseCustomAttribute(await this.#request('POST', `/${TAIGA_ITEM[type].attributes}-custom-attributes`, { body: attribute }));
  }

  async listMemberships(projectId: number): Promise<TaigaMembership[]> {
    return list(await this.#request('GET', '/memberships', { query: { project: projectId } }), 'membership list').map(parseMembership);
  }

  /** Invites a user by username or e-mail (`POST /memberships`). */
  async createMembership(membership: NewMembership): Promise<TaigaMembership> {
    return parseMembership(await this.#request('POST', '/memberships', { body: membership }));
  }

  /** Wiki page by slug, or undefined when the page does not exist. */
  async findWikiPage(projectId: number, slug: string): Promise<TaigaWikiPage | undefined> {
    const raw = await this.#find('GET', '/wiki/by_slug', { query: { slug, project: projectId } });
    return raw === undefined ? undefined : parseWikiPage(raw);
  }

  async createWikiPage(page: { project: number; slug: string; content: string }): Promise<{ id: number }> {
    return { id: field(record(await this.#request('POST', '/wiki', { body: page }), 'wiki page'), 'id', 'number', 'wiki page') };
  }

  /** Replaces a wiki page's Markdown (`PATCH /wiki/{id}` with its `version`, OCC like items). */
  async updateWikiPage(id: number, content: string, version: number): Promise<TaigaWikiPage> {
    return parseWikiPage(await this.#patch(`/wiki/${id}`, { content }, version));
  }

  // ---- Attachments (multipart) -----------------------------------------------------------------------

  /** Attachments of one object (`GET /{epics,userstories,tasks,wiki}/attachments?object_id=&project=`). */
  async listAttachments(type: AttachmentTargetType, projectId: number, objectId: number): Promise<TaigaAttachment[]> {
    const collection = type === 'wiki' ? 'wiki' : TAIGA_ITEM[type].collection;
    const raw = await this.#request('GET', `/${collection}/attachments`, { query: { object_id: objectId, project: projectId } });
    return parseList(raw, 'attachment', parseAttachment);
  }

  /**
   * Uploads `attachment.file` as multipart (`POST /{epics,userstories,tasks,wiki}/attachments`). The file is streamed
   * from disk (a file-backed Blob): it is never read into memory as a whole, and a retry (401, 429) reads it again.
   */
  async uploadAttachment(type: AttachmentTargetType, attachment: NewAttachment): Promise<TaigaAttachment> {
    const collection = type === 'wiki' ? 'wiki' : TAIGA_ITEM[type].collection;
    const form = new FormData();
    form.set('object_id', String(attachment.object_id));
    form.set('project', String(attachment.project));
    form.set('description', attachment.description);
    form.set('attached_file', await openAsBlob(attachment.file), attachment.name);
    return parseAttachment(await this.#request('POST', `/${collection}/attachments`, { form }));
  }

  /** Like #request, but a 404 means "absent" and returns undefined. */
  async #find(method: string, path: string, options: RequestOptions = {}): Promise<unknown> {
    try {
      return await this.#request(method, path, options);
    } catch (error) {
      if (error instanceof TaigaError && error.status === 404) return undefined;
      throw error;
    }
  }

  /** One API call: renews the token and retries once on 401, backs off and retries on 429. */
  async #request(method: string, path: string, options: RequestOptions = {}): Promise<unknown> {
    let renewed = false;
    for (let throttled = 0; ; ) {
      const authorization = this.#authorizer ? this.#authorizer.authorization() : this.#token && `Bearer ${this.#token}`;
      const response = await this.#send(method, path, options, authorization || undefined);
      if (response.status === 429 && throttled < MAX_THROTTLE_RETRIES) {
        await sleep(this.#backoffMs(response.retryAfter, throttled++));
        continue;
      }
      if (response.status === 401 && options.reauthenticate !== false) {
        if (!renewed && (await (this.#authorizer ? this.#authorizer.renew(authorization || '') : this.#renewToken()))) {
          renewed = true;
          continue;
        }
        throw new TaigaAuthError(
          this.#authorizer ? this.#authorizer.credential : this.#credentials ? 'password' : 'token',
          `Taiga at ${this.apiUrl} rejected the access token: ${this.#failure(method, path, response)}`,
          response.status,
        );
      }
      if (!response.ok) {
        const suffix = response.status === 429 ? ` (still throttled after ${MAX_THROTTLE_RETRIES} retries)` : '';
        throw new TaigaError(`${this.#failure(method, path, response)}${suffix}`, response.status);
      }
      if (response.text === '') return undefined;
      try {
        return JSON.parse(response.text);
      } catch {
        throw new TaigaError(`${method} ${path}: Taiga returned a non-JSON response`, response.status);
      }
    }
  }

  async #send(method: string, path: string, options: RequestOptions, authorization: string | undefined): Promise<RawResponse> {
    const url = new URL(this.apiUrl + path);
    for (const [name, value] of Object.entries(options.query ?? {})) url.searchParams.set(name, String(value));
    const headers: Record<string, string> = { accept: 'application/json', 'x-disable-pagination': 'True' };
    if (authorization) headers.authorization = authorization;
    if (options.body !== undefined) headers['content-type'] = 'application/json';

    try {
      const response = await fetch(url, {
        method,
        headers,
        // FormData (multipart, fetch sets the boundary) streams its file-backed Blobs from disk.
        body: options.form ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
      });
      const text = await response.text();
      return { status: response.status, ok: response.ok, retryAfter: response.headers.get('retry-after'), text };
    } catch (error) {
      // fetch() reports the real reason (ECONNREFUSED, DNS failure, ...) as the error's cause.
      const reason = error instanceof Error && error.cause !== undefined ? error.cause : error;
      throw new TaigaError(this.#secrets.redact(`cannot reach Taiga at ${this.apiUrl}: ${errorMessage(reason)}`));
    }
  }

  /** `METHOD /path failed: HTTP <status> <body>`, with any secret Taiga echoed redacted (before truncating). */
  #failure(method: string, path: string, response: RawResponse): string {
    const text = this.#secrets.redact(response.text);
    const detail = text.length > MAX_ERROR_BODY ? `${text.slice(0, MAX_ERROR_BODY)}…` : text;
    return `${method} ${path} failed: HTTP ${response.status}${detail ? ` ${detail}` : ''}`;
  }

  /** Wait before retrying a 429: `Retry-After` (seconds or HTTP date) when given, else 1, 2, 4… units; capped. */
  #backoffMs(retryAfter: string | null, attempt: number): number {
    let units = 2 ** attempt;
    if (retryAfter !== null && retryAfter.trim() !== '') {
      const seconds = Number(retryAfter);
      const date = Date.parse(retryAfter);
      if (Number.isFinite(seconds)) units = seconds;
      else if (!Number.isNaN(date)) units = (date - Date.now()) / 1000;
    }
    return Math.min(Math.max(units, 0), MAX_BACKOFF_UNITS) * this.#retryUnitMs;
  }
}
