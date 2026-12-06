// In-process fake of the Taiga REST API (https://docs.taiga.io/api.html).
// It is the single test seam for talking to Taiga: tests point TAIGA_API_URL at
// `fake.url` and assert on `fake.state` afterwards. Extend it (endpoints, hooks)
// instead of mocking internal modules.
//
// Fidelity rules (mirroring taiga-back):
// - Every route lives under /api/v1; everything except POST /auth, POST /auth/refresh and POST
//   /application-tokens/validate needs `Authorization: Bearer <token>` or `Application <application token>`. Access
//   tokens can be expired on demand (`expireTokens`); refresh tokens rotate on every `/auth/refresh`, like
//   taiga-back's SIMPLE_JWT settings. Application tokens never expire; one per (user, application), handed out again
//   until deleted (taiga-back `external_apps`).
// - Lists are paginated (30 per page, `x-pagination-*` headers) unless `x-disable-pagination` is sent.
// - Tags are stored lowercased and returned as `[name, color|null]` pairs. The epic, user story, task and issue
//   lists filter by `tags=a,b` (items carrying any listed tag, exact match), like taiga-back's TagsFilter.
// - Validation errors are 400 with DRF-style `{ field: [message] }` bodies. The fake is STRICTER than
//   Taiga on one point: unknown payload fields are rejected (Taiga silently ignores them), so typos
//   such as `project_id` instead of `project` fail loudly in tests.
// - PATCH implements OCC like taiga-back: `version` is required, and a stale version is refused with
//   400 {"version": "..."} only when a field in the payload was modified since that version.
// - Epic ↔ story links are unique per (epic, user_story); a duplicate POST is a 400.
// - Every epic, user story, task and issue gets a custom attribute values object (version 1, no values) when it is
//   created, like taiga-back's post_save signal. Its `attributes_values` keys are attribute ids as strings, a
//   PATCH replaces the whole object, and it has its own OCC `version`.
// - Every project gets the issue statuses, types, severities and priorities of taiga-back's default templates, with
//   their defaults (`New`, `Bug`, `Normal`, `Normal`). An issue created without one of them gets the project's
//   default (taiga-back `Issue.save`); an id that does not exist is a 400, one of another project a 403
//   (`IssueViewSet.pre_conditions_on_save`).
// - The epic, user story, task and issue lists (and the stories a sprint embeds) leave out `description`, like
//   taiga-back's list serializers (`EpicListSerializer`, `UserStoryListSerializer`, …); only the detail
//   (`GET /{epics,userstories,tasks,issues}/{id}`) and the create/edit responses carry it.

import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export const PAGE_SIZE = 30;

export interface FakeUser {
  id: number;
  username: string;
  password: string;
  email?: string;
}

/** Module flags of a project or template (`is_<module>_activated`). */
export interface FakeModules {
  is_epics_activated: boolean;
  is_backlog_activated: boolean;
  is_kanban_activated: boolean;
  is_issues_activated: boolean;
  is_wiki_activated: boolean;
}

export interface FakeRole {
  id: number;
  project: number;
  name: string;
  slug: string;
  /** Whether a story's points for this role count in its total; Product Owner and Stakeholder do not (taiga-back's templates). */
  computable: boolean;
}

export interface FakeTemplate {
  id: number;
  name: string;
  slug: string;
  modules: FakeModules;
  /** Roles copied into a project created from this template; the first is the owner's (`default_owner_role`). */
  roles: { name: string; slug: string }[];
}

export type FakeCustomAttributeType = 'epic' | 'userstory' | 'task' | 'issue';

export interface FakeCustomAttribute {
  id: number;
  itemType: FakeCustomAttributeType;
  project: number;
  name: string;
  description: string;
  type: string;
  order: number;
}

/** Custom attribute values of one item, `/{epics,userstories,tasks}/custom-attributes-values/{item}` (api.html#user-story-custom-attributes-values-get). */
export interface FakeCustomAttributeValues {
  itemType: FakeCustomAttributeType;
  /** Id of the epic, user story or task. */
  item: number;
  version: number;
  /** Attribute id (string) → value. */
  attributes_values: Record<string, unknown>;
}

export interface FakeMembership {
  id: number;
  project: number;
  role: number;
  /** Null for a pending e-mail invitation of someone without a Taiga account. */
  user: number | null;
  email: string | null;
}

export interface FakeWikiPage {
  id: number;
  project: number;
  slug: string;
  content: string;
  version: number;
}

export interface FakeProject {
  id: number;
  slug: string;
  name: string;
  members: number[];
  /** Shared ref sequence for epics/stories/tasks, like Taiga's per-project refs. */
  lastRef: number;
  description: string;
  is_private: boolean;
  creation_template: number | null;
  /** Members with project-admin rights (`i_am_admin`). */
  admins: number[];
  modules: FakeModules;
  /** Explicit tag colors (create_tag/edit_tag); tags used by items are added with a null color. */
  tagsColors: Record<string, string | null>;
  /** Values a new issue gets when its payload has none (taiga-back `Issue.save`), from the template defaults. */
  default_issue_status: number;
  default_issue_type: number;
  default_severity: number;
  default_priority: number;
}

export interface FakeEpic {
  id: number;
  ref: number;
  version: number;
  project: number;
  subject: string;
  description: string;
  tags: string[];
  status: number | null;
  assigned_to: number | null;
  /** Whether the epic's status is closed (absent: open); set it with `editItem`. */
  is_closed?: boolean;
}

/** Points estimate: role id → points id ("dictionary of points" in the Taiga API docs). */
export type FakePoints = Record<string, number>;

/** One value of a project's points scale (`points` of the project detail): `?` has a null value. */
export interface FakePointsValue {
  id: number;
  project: number;
  name: string;
  value: number | null;
  order: number;
}

export interface FakeUserStory {
  id: number;
  ref: number;
  version: number;
  project: number;
  subject: string;
  description: string;
  tags: string[];
  status: number | null;
  assigned_to: number | null;
  /** Taiga 6 assigns a story to several users; `GET /userstories?assigned_users=<id>` filters on them. */
  assigned_users: number[];
  milestone: number | null;
  points: FakePoints;
  is_closed: boolean;
  is_blocked: boolean;
  /** Why it is blocked (absent: no note); set it with `editItem` or `Object.assign`. */
  blocked_note?: string;
  /** When the story was closed (ISO 8601), null while open. */
  finish_date: string | null;
  /** Due day (YYYY-MM-DD, no time), null when the story has none. */
  due_date: string | null;
  /** Name of the story's status in list responses; null for the template default (`Done` closed, `New` open). */
  status_name: string | null;
  /** Sum of the points of every role, null when none is estimated; read-only on Taiga, set it directly. */
  total_points: number | null;
  /** When the story was created and last modified (ISO 8601): the time it was added; override them to seed dates. */
  created_date: string;
  modified_date: string;
}

export interface FakeTask {
  id: number;
  ref: number;
  version: number;
  project: number;
  user_story: number | null;
  subject: string;
  description: string;
  tags: string[];
  status: number | null;
  assigned_to: number | null;
  milestone: number | null;
  is_closed: boolean;
  is_blocked: boolean;
  /** When the task was closed (ISO 8601; Taiga names it `finished_date` on tasks), null while open. */
  finished_date: string | null;
  /** Due day (YYYY-MM-DD, no time), null when the task has none. */
  due_date: string | null;
  /** Name of the task's status in list responses; null for the template default (`Closed` closed, `New` open). */
  status_name: string | null;
  created_date: string;
  modified_date: string;
}

/** A sprint ("milestone detail" in the Taiga API docs); its stories and tasks point at it with `milestone`. */
export interface FakeMilestone {
  id: number;
  project: number;
  name: string;
  slug: string;
  /** First and last day (YYYY-MM-DD). */
  estimated_start: string;
  estimated_finish: string;
  closed: boolean;
}

/** An issue ("issue detail" in the Taiga API docs). */
export interface FakeIssue {
  id: number;
  ref: number;
  version: number;
  project: number;
  subject: string;
  description: string;
  tags: string[];
  status: number | null;
  assigned_to: number | null;
  milestone: number | null;
  type: number | null;
  severity: number | null;
  priority: number | null;
  is_closed: boolean;
  /** When the issue was closed (ISO 8601; Taiga names it `finished_date`), null while open. */
  finished_date: string | null;
  /** When the issue was created and last modified (ISO 8601): the time it was added; override them to seed dates. */
  created_date: string;
  modified_date: string;
}

/** An issue type, severity or priority of a project ("issue type detail", "severity detail", "priority detail"). */
export interface FakeIssueValue {
  id: number;
  project: number;
  name: string;
  order: number;
  color: string;
}

/** An issue status of a project ("issue status detail" in the Taiga API docs). */
export interface FakeIssueStatus extends FakeIssueValue {
  slug: string;
  is_closed: boolean;
}

/** Epic ↔ user story link ("epic related user story detail" in the Taiga API docs). */
export interface FakeEpicRelatedUserStory {
  epic: number;
  user_story: number;
  order: number;
}

/** A user story status of a project ("user story status detail" in the Taiga API docs). */
export interface FakeStoryStatus {
  id: number;
  project: number;
  name: string;
  slug: string;
  order: number;
  is_closed: boolean;
  is_archived: boolean;
}

/** A task status of a project ("task status detail" in the Taiga API docs). */
export interface FakeTaskStatus {
  id: number;
  project: number;
  name: string;
  slug: string;
  order: number;
  is_closed: boolean;
}

/** A comment added with `PATCH /userstories/{id}` (`comment` field); taiga-back keeps it in the item's history. */
export interface FakeComment {
  itemType: FakeCustomAttributeType;
  item: number;
  user: number;
  comment: string;
}

/** Items with a history on Taiga (`GET /history/{kind}/{id}`) that the fake models. */
export type FakeHistoryKind = 'userstory' | 'task' | 'issue';

/**
 * A change in an item's history as taiga-back stores it (`history.HistoryEntry`, type 1 "change";
 * taiga/projects/history/models.py): `diff` holds the raw value before and after of each changed field (ids for
 * `status` and `milestone`), `values` the names of those ids (`{ status: { "<id>": "<name>" } }`), from which taiga-back
 * renders `values_diff`. A comment is an entry too, usually with an empty `diff`.
 */
export interface FakeHistoryEntry {
  id: string;
  kind: FakeHistoryKind;
  item: number;
  user: number;
  /** ISO 8601. */
  created_at: string;
  diff: Record<string, [unknown, unknown]>;
  values: Record<string, Record<string, string>>;
  comment: string;
}

/** An item with a history: a user story, task or issue. */
export type FakeHistoryItem = FakeUserStory | FakeTask | FakeIssue;

/** An Application (taiga-back `external_apps.Application`), created by an instance admin in Django admin. */
export interface FakeApplication {
  id: string;
  name: string;
}

/** A user's token for one application ("application token detail" in the Taiga API docs). */
export interface FakeApplicationToken {
  id: number;
  user: number;
  application: string;
  auth_code: string | null;
  state: string | null;
  token: string | null;
}

export type FakeItem = FakeEpic | FakeUserStory | FakeTask | FakeIssue;

/** URL segment of the attachment endpoints (`/{type}/attachments`), one per content type. */
export type FakeAttachmentObjectType = 'epics' | 'userstories' | 'tasks' | 'issues' | 'wiki';

/** An attachment ("attachment detail" in the Taiga API docs) plus its stored bytes. */
export interface FakeAttachment {
  id: number;
  project: number;
  objectType: FakeAttachmentObjectType;
  object_id: number;
  /** Base name of the uploaded file name, like taiga-back's pre_save. */
  name: string;
  size: number;
  /** Hex sha1 of the bytes, like taiga-back's Attachment._generate_sha1. */
  sha1: string;
  description: string;
  is_deprecated: boolean;
  from_comment: boolean;
  content: Buffer;
}

/** A file part of a multipart request. */
export interface FakeUploadedFile {
  filename: string;
  content: Buffer;
}

/** Parsed `multipart/form-data` request body (the recorded `body` of such requests). */
export class MultipartForm {
  readonly fields: Record<string, string>;
  readonly files: Record<string, FakeUploadedFile>;

  constructor(fields: Record<string, string>, files: Record<string, FakeUploadedFile>) {
    this.fields = fields;
    this.files = files;
  }
}

export interface FakeState {
  users: FakeUser[];
  projects: FakeProject[];
  epics: FakeEpic[];
  userStories: FakeUserStory[];
  tasks: FakeTask[];
  milestones: FakeMilestone[];
  issues: FakeIssue[];
  issueStatuses: FakeIssueStatus[];
  issueTypes: FakeIssueValue[];
  severities: FakeIssueValue[];
  priorities: FakeIssueValue[];
  epicRelatedUserStories: FakeEpicRelatedUserStory[];
  storyStatuses: FakeStoryStatus[];
  taskStatuses: FakeTaskStatus[];
  points: FakePointsValue[];
  comments: FakeComment[];
  /** Changes of items' histories, in the order they were added (seed them with `addHistory` and its helpers). */
  history: FakeHistoryEntry[];
  templates: FakeTemplate[];
  roles: FakeRole[];
  customAttributes: FakeCustomAttribute[];
  customAttributeValues: FakeCustomAttributeValues[];
  memberships: FakeMembership[];
  wikiPages: FakeWikiPage[];
  attachments: FakeAttachment[];
  applications: FakeApplication[];
  applicationTokens: FakeApplicationToken[];
}

export interface RecordedRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: IncomingMessage['headers'];
  body: unknown;
  /** `performance.now()` when the request arrived (for asserting backoff delays). */
  at: number;
}

export interface InterceptRule {
  method: string;
  /** Path below /api/v1, e.g. `/epics` or a RegExp matched against it. */
  path: string | RegExp;
  status: number;
  body?: unknown;
  /** Builds the body from the intercepted request instead (e.g. a server echoing what it received). */
  bodyFrom?: (request: RecordedRequest) => unknown;
  headers?: Record<string, string>;
  /** How many matching requests to let through untouched before intercepting (default 0). */
  after?: number;
  /** How many matching requests to intercept (default 1). */
  times?: number;
}

export interface RequestHook {
  method: string;
  /** Path below /api/v1, or a RegExp matched against it. */
  path: string | RegExp;
  /** Runs right before the fake handles the matching request, e.g. to simulate a concurrent edit. */
  run: () => void;
  /** How many matching requests trigger the hook (default 1). */
  times?: number;
}

export interface FakeTaiga {
  /** Value for TAIGA_API_URL (includes /api/v1, like the real instance). */
  url: string;
  state: FakeState;
  /** Every request received, in order (POST /auth bodies included; do not print them). */
  requests: RecordedRequest[];
  /** Default credentials accepted by POST /auth. */
  user: FakeUser;
  /**
   * Instance settings. `projectSlugPrefix` mirrors taiga-back's DEFAULT_PROJECT_SLUG_PREFIX (slug = owner-name).
   * `maxBodyBytes` mimics the reverse proxy's limit (nginx `client_max_body_size`): a larger request body
   * gets nginx's HTML 413 page before reaching Taiga.
   */
  settings: { projectSlugPrefix: boolean; maxBodyBytes?: number };
  /** Seeds an attachment as if uploaded through `POST /{objectType}/attachments`. */
  addAttachment(input: { project: number; objectType: FakeAttachmentObjectType; object_id: number; name: string; content: Buffer | string; description?: string }): FakeAttachment;
  addProject(input: {
    slug: string;
    name?: string;
    members?: number[];
    /** Default: every member is admin. */
    admins?: number[];
    is_private?: boolean;
    /** Default: scrum template roles; modules default to all enabled. */
    modules?: Partial<FakeModules>;
    tagsColors?: Record<string, string | null>;
  }): FakeProject;
  addEpic(input: FakeItemInput): FakeEpic;
  /** Registers an Application, as the instance admin does in Django admin. */
  addApplication(name: string): FakeApplication;
  addUser(input: { username: string; email?: string }): FakeUser;
  addCustomAttribute(input: { itemType: FakeCustomAttributeType; project: number; name: string; description?: string; type?: string }): FakeCustomAttribute;
  /** Sets an item's custom attribute values like a Taiga user would (replaces them, bumps `version`). */
  editAttributeValues(itemType: FakeCustomAttributeType, item: number, values: Record<string, unknown>): void;
  /** Adds a membership; an existing user (by id) also becomes a project member. */
  addMembership(input: { project: number; role: string; user?: number; email?: string }): FakeMembership;
  addWikiPage(input: { project: number; slug: string; content: string }): FakeWikiPage;
  /** Edits a wiki page like a Taiga user would: bumps `version`, recorded for OCC checks. */
  editWikiPage(page: FakeWikiPage, changes: Partial<Pick<FakeWikiPage, 'content' | 'slug'>>): void;
  /** Answer the next matching request(s) with a canned response instead of handling it. */
  intercept(rule: InterceptRule): void;
  addUserStory(input: FakeItemInput): FakeUserStory;
  addTask(input: FakeItemInput & { user_story?: number }): FakeTask;
  /** Adds a user story or task status to a project, after the template's own ones. */
  addStatus(kind: 'userstory' | 'task', input: { project: number; name: string; is_closed: boolean }): FakeStoryStatus | FakeTaskStatus;
  /** Adds a sprint; set `milestone` on stories and tasks to put them in it. */
  addMilestone(input: { project: number; name: string; estimated_start: string; estimated_finish: string; closed?: boolean }): FakeMilestone;
  /** Adds an issue; values left out get the project's defaults, like an issue created on Taiga. */
  addIssue(input: FakeItemInput & Partial<Pick<FakeIssue, 'type' | 'severity' | 'priority' | 'status'>>): FakeIssue;
  addEpicRelatedUserStory(epic: number, userStory: number): FakeEpicRelatedUserStory;
  /** Edits an item like a Taiga user would: bumps `version` and records the fields for OCC checks. */
  editItem<T extends FakeItem>(item: T, changes: Partial<Omit<T, 'id' | 'ref' | 'version' | 'project'>>): void;
  /**
   * Records a change in the history of a user story, task or issue (`GET /history/{userstory|task|issue}/{id}`), made
   * by `user` (default: the default user) at `at`. The item's `modified_date` moves to `at` when that is later; nothing
   * else changes: set the fields of the item's current state yourself.
   */
  addHistory(item: FakeHistoryItem, change: { at: string; diff?: FakeHistoryEntry['diff']; values?: FakeHistoryEntry['values']; comment?: string; user?: number }): FakeHistoryEntry;
  /** `addHistory` of a status change, by the names of statuses of the item's project (`from` null: none), with the comment saved with it. */
  addStatusChange(item: FakeHistoryItem, change: { at: string; from: string | null; to: string; comment?: string; user?: number }): FakeHistoryEntry;
  /** `addHistory` of a sprint change (`null`: in no sprint). */
  addMilestoneChange(item: FakeHistoryItem, change: { at: string; from: FakeMilestone | null; to: FakeMilestone | null }): FakeHistoryEntry;
  /** `addHistory` of a description edit. */
  addDescriptionChange(item: FakeHistoryItem, change: { at: string; from: string; to: string }): FakeHistoryEntry;
  /** Run a callback before the next matching request(s) are handled. */
  onRequest(hook: RequestHook): void;
  close(): Promise<void>;
  /** Every access and refresh token issued so far, in order (for asserting they never leak). */
  issuedTokens: string[];
  /** Issues an access token for the default user without POST /auth (e.g. for TAIGA_TOKEN). */
  issueToken(): string;
  /**
   * Expires every access token issued so far, like Taiga's 24h access-token lifetime running out,
   * once `after` more authenticated requests have been served (default 0: before the next one).
   * With `refresh: true` the refresh tokens are revoked too, forcing a new login.
   */
  expireTokens(options?: { after?: number; refresh?: boolean }): void;
}

type Json = Record<string, unknown>;

interface Reply {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
}

class HttpError extends Error {
  readonly reply: Reply;
  constructor(status: number, body: unknown) {
    super(`fake taiga ${status}`);
    this.reply = { status, body };
  }
}

const notFound = () => new HttpError(404, { _error_message: 'No matches the given query.', _error_type: 'taiga.base.exceptions.NotFound' });
const fieldErrors = (errors: Record<string, string[]>) => new HttpError(400, errors);

const EPIC_FIELDS: Record<string, true> = {
  project: true, subject: true, description: true, tags: true, assigned_to: true, status: true, color: true,
  client_requirement: true, team_requirement: true, is_blocked: true, blocked_note: true, epics_order: true,
  watchers: true,
};

// Create/edit payload fields documented for user stories and tasks (docs.taiga.io/api.html §18.2, §23.2), plus
// Taiga 6's due date and assignees (`assigned_users`) on stories.
const USER_STORY_FIELDS: Record<string, true> = {
  assigned_to: true, assigned_users: true, backlog_order: true, blocked_note: true, client_requirement: true, description: true,
  is_blocked: true, is_closed: true, kanban_order: true, milestone: true, points: true, project: true,
  sprint_order: true, status: true, subject: true, tags: true, team_requirement: true, watchers: true, comment: true,
  due_date: true,
};

// `comment` on tasks too: taiga-back keeps it in the task's history, like a story's.
const TASK_FIELDS: Record<string, true> = {
  assigned_to: true, blocked_note: true, description: true, is_blocked: true, is_closed: true, milestone: true,
  project: true, user_story: true, status: true, subject: true, tags: true, us_order: true, taskboard_order: true,
  is_iocaine: true, external_reference: true, watchers: true, due_date: true, comment: true,
};

// Create/edit payload fields documented for issues (docs.taiga.io/api.html §Issues), plus Taiga 6's due date.
const ISSUE_FIELDS: Record<string, true> = {
  assigned_to: true, blocked_note: true, description: true, is_blocked: true, is_closed: true, milestone: true,
  priority: true, project: true, severity: true, status: true, subject: true, tags: true, type: true, watchers: true,
  due_date: true, due_date_reason: true,
};

/**
 * Issue statuses, types, severities and priorities of taiga-back's default templates (scrum and kanban alike:
 * fixtures/initial_project_templates.json), each with the template's default.
 */
const TEMPLATE_ISSUE_STATUSES: [name: string, slug: string, closed: boolean][] = [
  ['New', 'new', false],
  ['In progress', 'in-progress', false],
  ['Ready for test', 'ready-for-test', true],
  ['Closed', 'closed', true],
  ['Needs Info', 'needs-info', false],
  ['Rejected', 'rejected', true],
  ['Postponed', 'postponed', false],
];
const TEMPLATE_ISSUE_VALUES: Record<'issueTypes' | 'severities' | 'priorities', { names: string[]; default: string }> = {
  issueTypes: { names: ['Bug', 'Question', 'Enhancement'], default: 'Bug' },
  severities: { names: ['Wishlist', 'Minor', 'Normal', 'Important', 'Critical'], default: 'Normal' },
  priorities: { names: ['Low', 'Normal', 'High'], default: 'Normal' },
};

/** Issue fields holding the id of a project value, and the list each id must come from. */
const ISSUE_VALUE_LISTS = { status: 'issueStatuses', type: 'issueTypes', severity: 'severities', priority: 'priorities' } as const;

const RELATED_USER_STORY_FIELDS: Record<string, true> = { epic: true, user_story: true, order: true };

/** URL segment of the epic, user story, task and issue endpoints (`/{segment}`, `/{segment}/{id}`, …). */
type ItemSegment = 'epics' | 'userstories' | 'tasks' | 'issues';

/**
 * Per URL segment: the item type (custom attributes, values objects), the item key of its values object and the
 * create/edit payload fields.
 */
const ITEM_KINDS: Record<ItemSegment, { itemType: FakeCustomAttributeType; valuesField: string; fields: Record<string, true> }> = {
  epics: { itemType: 'epic', valuesField: 'epic', fields: EPIC_FIELDS },
  userstories: { itemType: 'userstory', valuesField: 'user_story', fields: USER_STORY_FIELDS },
  tasks: { itemType: 'task', valuesField: 'task', fields: TASK_FIELDS },
  issues: { itemType: 'issue', valuesField: 'issue', fields: ISSUE_FIELDS },
};

/** Fixture input shared by `addEpic`, `addUserStory` and `addTask`. */
export interface FakeItemInput {
  project: number;
  subject: string;
  description?: string;
  tags?: string[];
}

/** Fields accepted by POST /projects and PATCH /projects/{id} (docs §10.2/10.5; `slug` is read-only in taiga-back). */
const PROJECT_FIELDS: Record<string, true> = {
  name: true, description: true, creation_template: true, is_backlog_activated: true, is_issues_activated: true,
  is_kanban_activated: true, is_private: true, is_wiki_activated: true, is_epics_activated: true, videoconferences: true,
  videoconferences_extra_data: true, total_milestones: true, total_story_points: true,
};

const MODULE_FLAGS = ['is_epics_activated', 'is_backlog_activated', 'is_kanban_activated', 'is_issues_activated', 'is_wiki_activated'] as const;

const CUSTOM_ATTRIBUTE_FIELDS: Record<string, true> = { name: true, description: true, order: true, project: true, type: true, extra: true };
/** taiga-back custom attribute types (`dropdown` needs `extra` options). */
const CUSTOM_ATTRIBUTE_TYPES = ['text', 'multiline', 'richtext', 'date', 'url', 'dropdown', 'checkbox', 'number'];

const HEX_COLOR = /^#([a-fA-F0-9]{6}|[a-fA-F0-9]{3})$/;

const SCRUM_ROLES = [
  { name: 'Product Owner', slug: 'product-owner' },
  { name: 'UX', slug: 'ux' },
  { name: 'Design', slug: 'design' },
  { name: 'Front', slug: 'front' },
  { name: 'Back', slug: 'back' },
  { name: 'Stakeholder', slug: 'stakeholder' },
];

/** taiga-back `slugify`: django slugify after unidecode (approximated: strip diacritics, đ → d). */
export function taigaSlugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/[-\s]+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '');
}

const permissionDenied = () =>
  new HttpError(403, { _error_message: 'You do not have permission to perform this action.', _error_type: 'taiga.base.exceptions.PermissionDenied' });

function unknownFields(data: Json, allowed: Record<string, true>, errors: Record<string, string[]>): void {
  for (const field of Object.keys(data)) {
    if (!Object.hasOwn(allowed, field)) errors[field] = ['Unknown field (the fake Taiga rejects unknown fields).'];
  }
}

function requireObject(body: unknown): Json {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw fieldErrors({ non_field_errors: ['Invalid data'] });
  return body as Json;
}

/** Writable fields of taiga-back's AttachmentValidator (multipart form fields and files). */
const ATTACHMENT_FIELDS: Record<string, true> = {
  object_id: true,
  project: true,
  attached_file: true,
  description: true,
  is_deprecated: true,
  from_comment: true,
  order: true,
};

/** nginx's default 413 page (Taiga's reverse proxy answers before the request reaches taiga-back). */
const NGINX_413 =
  '<html>\r\n<head><title>413 Request Entity Too Large</title></head>\r\n<body>\r\n' +
  '<center><h1>413 Request Entity Too Large</h1></center>\r\n<hr><center>nginx</center>\r\n</body>\r\n</html>\r\n';

/** Parses a `multipart/form-data` body with the platform's own parser (undici's `Response#formData`). */
async function parseMultipart(bytes: Buffer, contentType: string): Promise<MultipartForm | string> {
  let form: FormData;
  try {
    form = await new Response(bytes, { headers: { 'content-type': contentType } }).formData();
  } catch {
    return 'malformed multipart body';
  }
  const fields: Record<string, string> = {};
  const files: Record<string, FakeUploadedFile> = {};
  for (const [name, value] of form) {
    if (typeof value === 'string') fields[name] = value;
    else files[name] = { filename: value.name, content: Buffer.from(await value.arrayBuffer()) };
  }
  return new MultipartForm(fields, files);
}

export async function startFakeTaiga(): Promise<FakeTaiga> {
  const user: FakeUser = { id: 1, username: 'taigent-bot', password: 'fake-password-123', email: 'taigent-bot@example.test' };
  const state: FakeState = {
    users: [user],
    projects: [],
    epics: [],
    userStories: [],
    tasks: [],
    issues: [],
    milestones: [],
    issueStatuses: [],
    issueTypes: [],
    severities: [],
    priorities: [],
    epicRelatedUserStories: [],
    storyStatuses: [],
    taskStatuses: [],
    points: [],
    comments: [],
    templates: [
      {
        id: 1,
        name: 'Scrum',
        slug: 'scrum',
        modules: { is_epics_activated: false, is_backlog_activated: true, is_kanban_activated: false, is_issues_activated: true, is_wiki_activated: true },
        roles: SCRUM_ROLES,
      },
      {
        id: 2,
        name: 'Kanban',
        slug: 'kanban',
        modules: { is_epics_activated: false, is_backlog_activated: false, is_kanban_activated: true, is_issues_activated: false, is_wiki_activated: false },
        roles: SCRUM_ROLES,
      },
    ],
    roles: [],
    customAttributes: [],
    customAttributeValues: [],
    memberships: [],
    wikiPages: [],
    attachments: [],
    applications: [],
    applicationTokens: [],
    history: [],
  };
  const settings: FakeTaiga['settings'] = { projectSlugPrefix: false };
  const requests: RecordedRequest[] = [];
  const intercepts: InterceptRule[] = [];
  const hooks: RequestHook[] = [];
  const tokens = new Map<string, number>();
  let nextId = 1000;
  // Auth: access and refresh tokens map to a user id. Expiry is scheduled by expireTokens().
  const refreshTokens = new Map<string, number>();
  const issuedTokens: string[] = [];
  let tokenSeq = 0;
  let pendingExpiry: { after: number; refresh: boolean } | undefined;

  function issueTokens(userId: number): { auth_token: string; refresh: string } {
    const seq = ++tokenSeq;
    const pair = { auth_token: `token-${userId}-${seq}`, refresh: `refresh-${userId}-${seq}` };
    tokens.set(pair.auth_token, userId);
    refreshTokens.set(pair.refresh, userId);
    issuedTokens.push(pair.auth_token, pair.refresh);
    return pair;
  }

  function applyPendingExpiry(): void {
    if (!pendingExpiry) return;
    if (pendingExpiry.after > 0) {
      pendingExpiry.after -= 1;
      return;
    }
    tokens.clear();
    if (pendingExpiry.refresh) refreshTokens.clear();
    pendingExpiry = undefined;
  }

  // POST /auth/refresh (https://docs.taiga.io/api.html#auth-refresh): { refresh } → new token pair.
  function refreshAuth(body: unknown): Reply {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw fieldErrors({ non_field_errors: ['Invalid data'] });
    }
    const data = body as Json;
    const errors: Record<string, string[]> = {};
    for (const field of Object.keys(data)) {
      if (field !== 'refresh') errors[field] = ['Unknown field (the fake Taiga rejects unknown fields).'];
    }
    if (typeof data.refresh !== 'string' || data.refresh === '') errors.refresh = ['This field is required.'];
    if (Object.keys(errors).length > 0) throw fieldErrors(errors);
    const userId = refreshTokens.get(data.refresh as string);
    if (userId === undefined) throw new HttpError(401, { detail: 'Token is invalid or expired', code: 'token_not_valid' });
    refreshTokens.delete(data.refresh as string);
    return { status: 200, body: issueTokens(userId) };
  }

  function addRoles(project: FakeProject, roles: { name: string; slug: string }[]): void {
    for (const role of roles) {
      state.roles.push({ id: ++nextId, project: project.id, name: role.name, slug: role.slug, computable: !['product-owner', 'stakeholder'].includes(role.slug) });
    }
  }

  /** The points scale of the default templates (scrum and kanban alike), as taiga-back creates it with a project. */
  function addTemplatePoints(project: FakeProject): void {
    const scale: [name: string, value: number | null][] = [
      ['?', null], ['0', 0], ['1/2', 0.5], ['1', 1], ['2', 2], ['3', 3], ['5', 5], ['8', 8], ['10', 10], ['13', 13], ['20', 20], ['40', 40],
    ];
    scale.forEach(([name, value], index) => state.points.push({ id: ++nextId, project: project.id, name, value, order: index + 1 }));
  }

  function findRole(projectId: number, nameOrSlug: string): FakeRole | undefined {
    return state.roles.find((r) => r.project === projectId && (r.name === nameOrSlug || r.slug === nameOrSlug));
  }

  /**
   * The user story and task statuses of the default templates (scrum and kanban alike: taiga-back's
   * fixtures/initial_project_templates.json), as taiga-back creates them with a project.
   */
  function addTemplateStatuses(project: FakeProject): void {
    const storyStatuses: [name: string, slug: string, closed: boolean][] = [
      ['New', 'new', false],
      ['Ready', 'ready', false],
      ['In progress', 'in-progress', false],
      ['Ready for test', 'ready-for-test', false],
      ['Done', 'done', true],
      ['Archived', 'archived', true],
    ];
    storyStatuses.forEach(([name, slug, closed], index) => {
      state.storyStatuses.push({ id: ++nextId, project: project.id, name, slug, order: index + 1, is_closed: closed, is_archived: slug === 'archived' });
    });
    const taskStatuses: [name: string, slug: string, closed: boolean][] = [
      ['New', 'new', false],
      ['In progress', 'in-progress', false],
      ['Ready for test', 'ready-for-test', false],
      ['Closed', 'closed', true],
      ['Needs Info', 'needs-info', false],
    ];
    taskStatuses.forEach(([name, slug, closed], index) => {
      state.taskStatuses.push({ id: ++nextId, project: project.id, name, slug, order: index + 1, is_closed: closed });
    });
  }

  function addStatus(kind: 'userstory' | 'task', input: { project: number; name: string; is_closed: boolean }): FakeStoryStatus | FakeTaskStatus {
    const statuses: { project: number; order: number }[] = kind === 'userstory' ? state.storyStatuses : state.taskStatuses;
    const order = Math.max(0, ...statuses.filter((s) => s.project === input.project).map((s) => s.order)) + 1;
    const status: FakeTaskStatus = { id: ++nextId, slug: input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), order, ...input };
    if (kind === 'task') {
      state.taskStatuses.push(status);
      return status;
    }
    const storyStatus: FakeStoryStatus = { ...status, is_archived: false };
    state.storyStatuses.push(storyStatus);
    return storyStatus;
  }

  /**
   * The issue statuses, types, severities and priorities of the default templates, as taiga-back creates them with
   * project `projectId`; returns the project's defaults.
   */
  function addIssueValues(projectId: number): Pick<FakeProject, 'default_issue_status' | 'default_issue_type' | 'default_severity' | 'default_priority'> {
    const color = '#A9AABC';
    TEMPLATE_ISSUE_STATUSES.forEach(([name, slug, closed], index) => {
      state.issueStatuses.push({ id: ++nextId, project: projectId, name, slug, order: index + 1, color, is_closed: closed });
    });
    const defaults = {} as Record<keyof typeof TEMPLATE_ISSUE_VALUES, number>;
    for (const [list, values] of Object.entries(TEMPLATE_ISSUE_VALUES) as [keyof typeof TEMPLATE_ISSUE_VALUES, (typeof TEMPLATE_ISSUE_VALUES)[keyof typeof TEMPLATE_ISSUE_VALUES]][]) {
      values.names.forEach((name, index) => {
        state[list].push({ id: ++nextId, project: projectId, name, order: index + 1, color });
        if (name === values.default) defaults[list] = nextId;
      });
    }
    return {
      default_issue_status: state.issueStatuses.find((s) => s.project === projectId && s.slug === 'new')!.id,
      default_issue_type: defaults.issueTypes,
      default_severity: defaults.severities,
      default_priority: defaults.priorities,
    };
  }

  function addProject(input: Parameters<FakeTaiga['addProject']>[0]): FakeProject {
    const members = input.members ?? [user.id];
    const id = ++nextId;
    const project: FakeProject = {
      id,
      slug: input.slug,
      name: input.name ?? input.slug,
      members: [],
      lastRef: 0,
      description: '',
      is_private: input.is_private ?? true,
      creation_template: null,
      admins: input.admins ?? members,
      modules: { is_epics_activated: true, is_backlog_activated: true, is_kanban_activated: true, is_issues_activated: true, is_wiki_activated: true, ...input.modules },
      tagsColors: { ...input.tagsColors },
      ...addIssueValues(id),
    };
    state.projects.push(project);
    addRoles(project, SCRUM_ROLES);
    addTemplateStatuses(project);
    addTemplatePoints(project);
    for (const member of members) addMembership({ project: project.id, role: 'product-owner', user: member });
    return project;
  }

  function addUser(input: { username: string; email?: string }): FakeUser {
    const added: FakeUser = { id: ++nextId, username: input.username, password: `pw-${input.username}`, email: input.email };
    state.users.push(added);
    return added;
  }

  function addMembership(input: { project: number; role: string; user?: number; email?: string }): FakeMembership {
    const project = state.projects.find((p) => p.id === input.project);
    if (!project) throw new Error(`fake taiga: no project ${input.project}`);
    const role = findRole(project.id, input.role);
    if (!role) throw new Error(`fake taiga: no role ${input.role} in project ${project.id}`);
    const membership: FakeMembership = { id: ++nextId, project: project.id, role: role.id, user: input.user ?? null, email: input.email ?? null };
    state.memberships.push(membership);
    if (input.user !== undefined && !project.members.includes(input.user)) project.members.push(input.user);
    return membership;
  }

  function addCustomAttribute(input: { itemType: FakeCustomAttributeType; project: number; name: string; description?: string; type?: string }): FakeCustomAttribute {
    const order = state.customAttributes.filter((a) => a.project === input.project && a.itemType === input.itemType).length + 1;
    const attribute: FakeCustomAttribute = {
      id: ++nextId,
      itemType: input.itemType,
      project: input.project,
      name: input.name,
      description: input.description ?? '',
      type: input.type ?? 'text',
      order,
    };
    state.customAttributes.push(attribute);
    return attribute;
  }

  function addWikiPage(input: { project: number; slug: string; content: string }): FakeWikiPage {
    const page: FakeWikiPage = { id: ++nextId, project: input.project, slug: input.slug, content: input.content, version: 1 };
    state.wikiPages.push(page);
    return page;
  }

  /** The collection holding the epics, user stories, tasks or issues. */
  function itemsOf(itemType: FakeCustomAttributeType): FakeItem[] {
    return { epic: state.epics, userstory: state.userStories, task: state.tasks, issue: state.issues }[itemType];
  }

  /** Creates an epic, user story, task or issue with the next project ref and its (empty) custom attribute values. */
  function addItem<T extends FakeItem>(itemType: FakeCustomAttributeType, input: FakeItemInput, extra: Omit<T, Exclude<keyof FakeEpic, 'is_closed'>>): T {
    const project = state.projects.find((p) => p.id === input.project);
    if (!project) throw new Error(`fake taiga: no project ${input.project}`);
    const item = {
      id: ++nextId,
      ref: ++project.lastRef,
      version: 1,
      project: project.id,
      subject: input.subject,
      description: input.description ?? '',
      tags: (input.tags ?? []).map((t) => t.toLowerCase()),
      status: null,
      assigned_to: null,
      ...extra,
    } as T;
    itemsOf(itemType).push(item);
    createAttributeValues(itemType, item.id);
    return item;
  }

  function addEpic(input: FakeItemInput): FakeEpic {
    return addItem<FakeEpic>('epic', input, {});
  }

  function addUserStory(input: FakeItemInput): FakeUserStory {
    const now = new Date().toISOString();
    return addItem<FakeUserStory>('userstory', input, {
      assigned_users: [],
      milestone: null,
      points: {},
      is_closed: false,
      is_blocked: false,
      finish_date: null,
      due_date: null,
      status_name: null,
      total_points: null,
      created_date: now,
      modified_date: now,
    });
  }

  function addTask(input: FakeItemInput & { user_story?: number }): FakeTask {
    const now = new Date().toISOString();
    return addItem<FakeTask>('task', input, {
      user_story: input.user_story ?? null,
      milestone: null,
      is_closed: false,
      is_blocked: false,
      finished_date: null,
      due_date: null,
      status_name: null,
      created_date: now,
      modified_date: now,
    });
  }

  function addMilestone(input: Parameters<FakeTaiga['addMilestone']>[0]): FakeMilestone {
    if (!state.projects.some((p) => p.id === input.project)) throw new Error(`fake taiga: no project ${input.project}`);
    const slug = input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const milestone: FakeMilestone = { id: ++nextId, slug, closed: false, ...input };
    state.milestones.push(milestone);
    return milestone;
  }

  /**
   * A sprint as taiga-back's MilestoneSerializer returns it: its dates, `closed`, the summed points of its stories
   * (`total_points`, and `closed_points` of the closed ones) and the stories themselves (`user_stories`).
   */
  function milestoneJson(milestone: FakeMilestone): Json {
    const stories = state.userStories.filter((s) => s.milestone === milestone.id);
    const points = (list: FakeUserStory[]) => list.reduce((sum, s) => sum + (s.total_points ?? 0), 0);
    return {
      ...milestone,
      total_points: points(stories),
      closed_points: points(stories.filter((s) => s.is_closed)),
      user_stories: stories.map((story) => listJson(itemJson(story))),
    };
  }

  /**
   * `GET /milestones?project=` (in creation order) and `GET /milestones/{id}/stats`, whose counts follow taiga-back's
   * `MilestoneViewSet.stats`: stories by `is_closed`, tasks by their status's `is_closed`. Its `total_points` (points
   * per role) is left out: the report takes points from the milestone itself.
   */
  function routeMilestones(req: IncomingMessage, method: string, path: string, query: URLSearchParams, body: unknown, userId: number): Reply | undefined {
    if (path === '/milestones' && method === 'POST') return createMilestone(body, userId);
    if (method !== 'GET') return undefined;
    if (path === '/milestones') {
      const projectId = queryNumber(query, 'project');
      const milestones = state.milestones.filter((m) => visibleProject(m.project, userId) && (projectId === undefined || m.project === projectId));
      return paginate(req, query, milestones.map(milestoneJson));
    }
    const stats = /^\/milestones\/(\d+)\/stats$/.exec(path);
    if (!stats) return undefined;
    const milestone = state.milestones.find((m) => m.id === Number(stats[1]) && visibleProject(m.project, userId));
    if (!milestone) throw notFound();
    const stories = state.userStories.filter((s) => s.milestone === milestone.id);
    const tasks = state.tasks.filter((t) => t.milestone === milestone.id);
    return {
      status: 200,
      body: {
        name: milestone.name,
        estimated_start: milestone.estimated_start,
        estimated_finish: milestone.estimated_finish,
        total_userstories: stories.length,
        completed_userstories: stories.filter((s) => s.is_closed).length,
        total_tasks: tasks.length,
        completed_tasks: tasks.filter((t) => t.is_closed).length,
        iocaine_doses: 0,
        days: [],
      },
    };
  }

  /**
   * `POST /milestones` (taiga-back MilestoneViewSet/MilestoneValidator): `project`, `name`, `estimated_start` and
   * `estimated_finish` required, the name unique in its project, the start not after the finish; the slug is derived
   * server-side. Unknown fields are rejected, like everywhere in the fake.
   */
  function createMilestone(body: unknown, userId: number): Reply {
    const data = requireObject(body);
    const errors: Record<string, string[]> = {};
    unknownFields(data, { project: true, name: true, estimated_start: true, estimated_finish: true, disponibility: true, order: true }, errors);
    if (data.project === undefined) errors.project = ['This field is required.'];
    else if (!Number.isInteger(data.project) || !visibleProject(data.project, userId)) errors.project = [`Invalid pk "${String(data.project)}" - object does not exist.`];
    if (typeof data.name !== 'string' || data.name.trim() === '') errors.name = ['This field is required.'];
    const day = /^\d{4}-\d{2}-\d{2}$/;
    for (const field of ['estimated_start', 'estimated_finish'] as const) {
      if (data[field] === undefined) errors[field] = ['This field is required.'];
      else if (typeof data[field] !== 'string' || !day.test(data[field])) errors[field] = ['Date has wrong format. Use one of these formats instead: YYYY-MM-DD.'];
    }
    if (Object.keys(errors).length > 0) throw fieldErrors(errors);
    const input = { project: data.project as number, name: data.name as string, estimated_start: data.estimated_start as string, estimated_finish: data.estimated_finish as string };
    if (state.milestones.some((m) => m.project === input.project && m.name === input.name)) throw fieldErrors({ name: ['Name duplicated for the project'] });
    if (input.estimated_start > input.estimated_finish) throw fieldErrors({ estimated_start: ['The estimated start must be previous to the estimated finish.'] });
    return { status: 201, body: milestoneJson(addMilestone(input)) };
  }

  function addIssue(input: Parameters<FakeTaiga['addIssue']>[0]): FakeIssue {
    const project = state.projects.find((p) => p.id === input.project);
    if (!project) throw new Error(`fake taiga: no project ${input.project}`);
    const status = input.status ?? project.default_issue_status;
    const now = new Date().toISOString();
    const isClosed = state.issueStatuses.find((s) => s.id === status)?.is_closed ?? false;
    return addItem<FakeIssue>('issue', input, {
      milestone: null,
      type: input.type ?? project.default_issue_type,
      severity: input.severity ?? project.default_severity,
      priority: input.priority ?? project.default_priority,
      is_closed: isClosed,
      status,
      finished_date: isClosed ? now : null,
      created_date: now,
      modified_date: now,
    } as Omit<FakeIssue, Exclude<keyof FakeEpic, 'is_closed'>>);
  }

  /** Tags of the project (`tags_colors`): explicit colors plus tags used by items (null color), like taiga-back. */
  function projectTagsColors(project: FakeProject): Record<string, string | null> {
    const colors: Record<string, string | null> = {};
    for (const epic of state.epics) if (epic.project === project.id) for (const tag of epic.tags) colors[tag] = null;
    return { ...colors, ...project.tagsColors };
  }

  function customAttributeJson(attribute: FakeCustomAttribute): Json {
    const { itemType: _itemType, ...rest } = attribute;
    return { ...rest, extra: null };
  }

  /** Project detail object (docs §48.2), limited to the fields taigent reads. */
  function projectJson(project: FakeProject, userId: number): Json {
    const attributes = (itemType: FakeCustomAttributeType) =>
      state.customAttributes.filter((a) => a.project === project.id && a.itemType === itemType).map(customAttributeJson);
    return {
      id: project.id,
      slug: project.slug,
      name: project.name,
      description: project.description,
      is_private: project.is_private,
      creation_template: project.creation_template,
      i_am_member: project.members.includes(userId),
      i_am_admin: project.members.includes(userId) && project.admins.includes(userId),
      ...project.modules,
      tags_colors: projectTagsColors(project),
      roles: state.roles.filter((r) => r.project === project.id).map(({ id, name, slug, computable }) => ({ id, name, slug, computable, project: project.id })),
      points: state.points.filter((p) => p.project === project.id).sort((a, b) => a.order - b.order).map(({ id, name, value }) => ({ id, name, value })),
      us_statuses: state.storyStatuses.filter((s) => s.project === project.id).sort((a, b) => a.order - b.order).map(({ id, name, slug, is_closed }) => ({ id, name, slug, is_closed })),
      task_statuses: state.taskStatuses.filter((s) => s.project === project.id).sort((a, b) => a.order - b.order).map(({ id, name, slug, is_closed }) => ({ id, name, slug, is_closed })),
      members: project.members.map((id) => {
        const member = state.users.find((u) => u.id === id)!;
        const role = state.roles.find((r) => r.id === state.memberships.find((m) => m.project === project.id && m.user === id)?.role);
        return { id, username: member.username, full_name: member.username, role: role?.id ?? null, role_name: role?.name ?? null, is_active: true };
      }),
      epic_custom_attributes: attributes('epic'),
      userstory_custom_attributes: attributes('userstory'),
      task_custom_attributes: attributes('task'),
      issue_custom_attributes: attributes('issue'),
    };
  }

  /** Visible in detail endpoints: members always, everyone for public projects. */
  function readableProject(project: FakeProject, userId: number): boolean {
    return project.members.includes(userId) || !project.is_private;
  }

  /** Project for an admin-only write, or 404 (invisible) / 403 (not admin), like taiga-back. */
  function adminProject(id: unknown, userId: number): FakeProject {
    const project = state.projects.find((p) => p.id === id);
    if (!project || !readableProject(project, userId)) throw notFound();
    if (!project.members.includes(userId) || !project.admins.includes(userId)) throw permissionDenied();
    return project;
  }

  function membershipJson(membership: FakeMembership): Json {
    const member = state.users.find((u) => u.id === membership.user);
    const role = state.roles.find((r) => r.id === membership.role)!;
    const project = state.projects.find((p) => p.id === membership.project)!;
    return {
      id: membership.id,
      project: membership.project,
      project_slug: project.slug,
      role: role.id,
      role_name: role.name,
      user: membership.user,
      email: membership.email,
      user_email: member?.email ?? null,
      full_name: member?.username ?? null,
      is_admin: membership.user !== null && project.admins.includes(membership.user),
    };
  }

  function createProject(body: unknown, userId: number): Reply {
    const data = requireObject(body);
    const errors: Record<string, string[]> = {};
    unknownFields(data, PROJECT_FIELDS, errors);
    if (typeof data.name !== 'string' || data.name.trim() === '') errors.name = ['This field is required.'];
    if (typeof data.description !== 'string' || data.description.trim() === '') errors.description = ['This field is required.'];
    const template = data.creation_template === undefined ? state.templates.find((t) => t.slug === 'scrum') : state.templates.find((t) => t.id === data.creation_template);
    if (!template) errors.creation_template = [`Invalid pk "${String(data.creation_template)}" - object does not exist.`];
    for (const flag of [...MODULE_FLAGS, 'is_private']) {
      if (data[flag] !== undefined && typeof data[flag] !== 'boolean') errors[flag] = ['Must be a valid boolean.'];
    }
    if (Object.keys(errors).length > 0) throw fieldErrors(errors);
    const owner = state.users.find((u) => u.id === userId)!;
    const base = taigaSlugify(settings.projectSlugPrefix ? `${owner.username}-${data.name as string}` : (data.name as string)) || 'null';
    let slug = base;
    for (let suffix = 1; state.projects.some((p) => p.slug === slug); suffix += 1) slug = `${base}-${suffix}`;
    const modules = { ...template!.modules };
    for (const flag of MODULE_FLAGS) if (typeof data[flag] === 'boolean') modules[flag] = data[flag] as boolean;
    const id = ++nextId;
    const project: FakeProject = {
      id,
      slug,
      name: data.name as string,
      members: [],
      lastRef: 0,
      description: data.description as string,
      is_private: (data.is_private as boolean | undefined) ?? true,
      creation_template: template!.id,
      admins: [userId],
      modules,
      tagsColors: {},
      ...addIssueValues(id),
    };
    state.projects.push(project);
    addRoles(project, template!.roles);
    addTemplateStatuses(project);
    addTemplatePoints(project);
    addMembership({ project: project.id, role: template!.roles[0]!.slug, user: userId });
    return { status: 201, body: projectJson(project, userId) };
  }

  function patchProject(project: FakeProject, body: unknown, userId: number): Reply {
    const data = requireObject(body);
    const errors: Record<string, string[]> = {};
    unknownFields(data, PROJECT_FIELDS, errors);
    delete errors.creation_template;
    if (data.creation_template !== undefined) errors.creation_template = ['Only used when creating a project.'];
    for (const flag of [...MODULE_FLAGS, 'is_private']) {
      if (data[flag] !== undefined && typeof data[flag] !== 'boolean') errors[flag] = ['Must be a valid boolean.'];
    }
    if (data.name !== undefined && (typeof data.name !== 'string' || data.name.trim() === '')) errors.name = ['This field is required.'];
    if (data.description !== undefined && typeof data.description !== 'string') errors.description = ['Not a valid string.'];
    if (Object.keys(errors).length > 0) throw fieldErrors(errors);
    for (const flag of MODULE_FLAGS) if (typeof data[flag] === 'boolean') project.modules[flag] = data[flag] as boolean;
    if (typeof data.is_private === 'boolean') project.is_private = data.is_private;
    if (typeof data.name === 'string') project.name = data.name;
    if (typeof data.description === 'string') project.description = data.description;
    return { status: 200, body: projectJson(project, userId) };
  }

  function tagOperation(project: FakeProject, action: 'create_tag' | 'edit_tag', body: unknown): Reply {
    const data = requireObject(body);
    const errors: Record<string, string[]> = {};
    const existing = projectTagsColors(project);
    if (action === 'create_tag') {
      unknownFields(data, { tag: true, color: true }, errors);
      if (typeof data.tag !== 'string' || data.tag === '') errors.tag = ['This field is required.'];
      else if (Object.hasOwn(existing, data.tag)) errors.tag = ['This tag already exists.'];
    } else {
      unknownFields(data, { from_tag: true, to_tag: true, color: true }, errors);
      if (typeof data.from_tag !== 'string' || data.from_tag === '') errors.from_tag = ['This field is required.'];
      else if (!Object.hasOwn(existing, data.from_tag)) errors.from_tag = ["The tag doesn't exist."];
      if (data.to_tag !== undefined && data.to_tag !== data.from_tag) errors.to_tag = ['Renaming tags is not supported by the fake.'];
    }
    if (data.color !== undefined && data.color !== null && (typeof data.color !== 'string' || (data.color !== '' && !HEX_COLOR.test(data.color)))) {
      errors.color = ['The color is not a valid HEX color.'];
    }
    if (Object.keys(errors).length > 0) throw fieldErrors(errors);
    const tag = (action === 'create_tag' ? data.tag : data.from_tag) as string;
    project.tagsColors[tag] = typeof data.color === 'string' && data.color !== '' ? data.color : action === 'edit_tag' ? (existing[tag] ?? null) : null;
    return { status: 200 };
  }

  function createCustomAttribute(itemType: FakeCustomAttributeType, body: unknown, userId: number): Reply {
    const data = requireObject(body);
    const errors: Record<string, string[]> = {};
    unknownFields(data, CUSTOM_ATTRIBUTE_FIELDS, errors);
    if (data.project === undefined) errors.project = ['This field is required.'];
    if (typeof data.name !== 'string' || data.name.trim() === '') errors.name = ['This field is required.'];
    if (data.description !== undefined && typeof data.description !== 'string') errors.description = ['Not a valid string.'];
    if (data.order !== undefined && !Number.isInteger(data.order)) errors.order = ['Enter a whole number.'];
    if (data.type !== undefined && !CUSTOM_ATTRIBUTE_TYPES.includes(data.type as string)) errors.type = [`Select a valid choice. ${String(data.type)} is not one of the available choices.`];
    if (Object.keys(errors).length > 0) throw fieldErrors(errors);
    const project = adminProject(data.project, userId);
    if (state.customAttributes.some((a) => a.project === project.id && a.itemType === itemType && a.name === data.name)) {
      throw fieldErrors({ __all__: ['Custom attribute with this Name and Project already exists.'] });
    }
    const attribute = addCustomAttribute({ itemType, project: project.id, name: data.name as string, description: data.description as string | undefined, type: data.type as string | undefined });
    return { status: 201, body: customAttributeJson(attribute) };
  }

  function createMembership(body: unknown, userId: number): Reply {
    const data = requireObject(body);
    const errors: Record<string, string[]> = {};
    unknownFields(data, { project: true, role: true, username: true }, errors);
    if (data.project === undefined) errors.project = ['This field is required.'];
    if (data.role === undefined) errors.role = ['This field is required.'];
    if (typeof data.username !== 'string' || data.username === '') errors.username = ['This field is required.'];
    if (Object.keys(errors).length > 0) throw fieldErrors(errors);
    const project = adminProject(data.project, userId);
    const role = state.roles.find((r) => r.id === data.role && r.project === project.id);
    if (!role) throw fieldErrors({ role: [`Invalid pk "${String(data.role)}" - object does not exist.`] });
    const name = (data.username as string).toLowerCase();
    const invited = state.users.find((u) => u.username.toLowerCase() === name || u.email?.toLowerCase() === name);
    if (!invited && !name.includes('@')) throw fieldErrors({ username: ['The user must be a valid contact'] });
    const duplicate = state.memberships.some(
      (m) => m.project === project.id && (invited ? m.user === invited.id : m.email?.toLowerCase() === name),
    );
    if (duplicate) throw fieldErrors({ username: ['The user is already member of the project'] });
    const membership = addMembership({ project: project.id, role: role.slug, user: invited?.id, email: invited ? undefined : (data.username as string) });
    if (invited) membership.email = data.username as string;
    return { status: 201, body: membershipJson(membership) };
  }

  function createWikiPage(body: unknown, userId: number): Reply {
    const data = requireObject(body);
    const errors: Record<string, string[]> = {};
    unknownFields(data, { project: true, slug: true, content: true, watchers: true }, errors);
    if (data.project === undefined) errors.project = ['This field is required.'];
    if (typeof data.slug !== 'string' || data.slug === '') errors.slug = ['This field is required.'];
    if (typeof data.content !== 'string') errors.content = ['This field is required.'];
    if (Object.keys(errors).length > 0) throw fieldErrors(errors);
    const project = visibleProject(data.project, userId);
    if (!project) throw fieldErrors({ project: [`Invalid pk "${String(data.project)}" - object does not exist.`] });
    if (state.wikiPages.some((p) => p.project === project.id && p.slug === data.slug)) {
      throw fieldErrors({ __all__: ['Wiki page with this Project and Slug already exists.'] });
    }
    return { status: 201, body: { ...addWikiPage({ project: project.id, slug: data.slug as string, content: data.content as string }) } };
  }

  /** Routes used by `taigent bootstrap` (project, tags, custom attributes, memberships, wiki). */
  function bootstrapRoute(method: string, path: string, query: URLSearchParams, body: unknown, userId: number): Reply | undefined {
    if (method === 'GET' && path === '/users/me') {
      const me = state.users.find((u) => u.id === userId)!;
      return { status: 200, body: { id: me.id, username: me.username, email: me.email ?? null, full_name: me.username } };
    }
    if (method === 'POST' && path === '/projects') return createProject(body, userId);

    const projectPath = /^\/projects\/(\d+)(?:\/(create_tag|edit_tag))?$/.exec(path);
    if (projectPath) {
      const id = Number(projectPath[1]);
      const action = projectPath[2] as 'create_tag' | 'edit_tag' | undefined;
      if (!action && method === 'GET') {
        const project = state.projects.find((p) => p.id === id && readableProject(p, userId));
        if (!project) throw notFound();
        return { status: 200, body: projectJson(project, userId) };
      }
      if (!action && method === 'PATCH') return patchProject(adminProject(id, userId), body, userId);
      if (action && method === 'POST') return tagOperation(adminProject(id, userId), action, body);
    }

    const attributes = /^\/(epic|userstory|task|issue)-custom-attributes$/.exec(path);
    if (attributes) {
      const itemType = attributes[1] as FakeCustomAttributeType;
      if (method === 'POST') return createCustomAttribute(itemType, body, userId);
      if (method === 'GET') {
        const projectId = Number(query.get('project'));
        const list = state.customAttributes.filter((a) => a.itemType === itemType && a.project === projectId && visibleProject(a.project, userId));
        return { status: 200, body: list.map(customAttributeJson) };
      }
    }

    if (path === '/memberships') {
      if (method === 'POST') return createMembership(body, userId);
      if (method === 'GET') {
        const projectId = Number(query.get('project'));
        const list = state.memberships.filter((m) => m.project === projectId && visibleProject(m.project, userId));
        return { status: 200, body: list.map(membershipJson) };
      }
    }

    if (method === 'GET' && path === '/wiki/by_slug') {
      const page = state.wikiPages.find(
        (p) => p.slug === query.get('slug') && p.project === Number(query.get('project')) && visibleProject(p.project, userId),
      );
      if (!page) throw notFound();
      return { status: 200, body: { ...page } };
    }
    if (method === 'POST' && path === '/wiki') return createWikiPage(body, userId);
    const wikiPage = /^\/wiki\/(\d+)$/.exec(path);
    if (wikiPage && method === 'PATCH') return patchWikiPage(Number(wikiPage[1]), body, userId);
    return undefined;
  }

  function visibleProject(id: unknown, userId: number): FakeProject | undefined {
    return state.projects.find((p) => p.id === id && p.members.includes(userId));
  }

  function paginate(req: IncomingMessage, query: URLSearchParams, items: unknown[]): Reply {
    if (req.headers['x-disable-pagination'] !== undefined) return { status: 200, body: items };
    const page = Number(query.get('page') ?? '1');
    const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
    if (!Number.isInteger(page) || page < 1 || page > pages) throw notFound();
    const headers: Record<string, string> = {
      'x-paginated': 'true',
      'x-paginated-by': String(PAGE_SIZE),
      'x-pagination-count': String(items.length),
      'x-pagination-current': String(page),
    };
    if (page < pages) headers['x-pagination-next'] = `?page=${page + 1}`;
    return { status: 200, body: items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), headers };
  }

  function validateTags(value: unknown): string[] {
    if (!Array.isArray(value)) throw fieldErrors({ tags: ['Expected a list of items.'] });
    return value.map((tag) => {
      if (typeof tag === 'string') return tag;
      if (Array.isArray(tag) && tag.length === 2 && typeof tag[0] === 'string') {
        const color = tag[1];
        if (color === null || color === '' || (typeof color === 'string' && /^#([a-fA-F0-9]{6}|[a-fA-F0-9]{3})$/.test(color))) {
          return tag[0];
        }
      }
      throw fieldErrors({ tags: [`Invalid tag '${JSON.stringify(tag)}'. it must be the name or a pair '["name", "hex color/" | null]'.`] });
    });
  }

  function createEpic(body: unknown, userId: number): Reply {
    const { data, tags } = validateItemPayload(body, EPIC_FIELDS, userId);
    const epic = addEpic({
      project: data.project as number,
      subject: data.subject as string,
      description: (data.description as string | undefined) ?? '',
      tags: tags ?? [],
    });
    return { status: 201, body: itemJson(epic) };
  }

  // --- User stories, tasks, epic ↔ story links, PATCH with OCC (ticket #4) ---

  /** Fields changed by each edit, per item: entry i = fields modified going from version i+1 to i+2. */
  const editHistory = new WeakMap<FakeItem | FakeWikiPage, string[][]>();

  /** Values saves per values object: entry i = whether going from version i+1 to i+2 changed `attributes_values`. */
  const valuesHistory = new WeakMap<FakeCustomAttributeValues, boolean[]>();

  /** taiga-back creates the (empty) values object of every new epic, user story and task in a post_save signal. */
  function createAttributeValues(itemType: FakeCustomAttributeType, item: number): void {
    state.customAttributeValues.push({ itemType, item, version: 1, attributes_values: {} });
  }

  function saveAttributeValues(values: FakeCustomAttributeValues, next: Record<string, unknown>): void {
    valuesHistory.set(values, [...(valuesHistory.get(values) ?? []), JSON.stringify(values.attributes_values) !== JSON.stringify(next)]);
    values.attributes_values = next;
    values.version += 1;
  }

  function editAttributeValues(itemType: FakeCustomAttributeType, item: number, next: Record<string, unknown>): void {
    const values = state.customAttributeValues.find((v) => v.itemType === itemType && v.item === item);
    if (!values) throw new Error(`fake taiga: no ${itemType} ${item}`);
    saveAttributeValues(values, next);
  }

  /** GET/PATCH `/{epics,userstories,tasks,issues}/custom-attributes-values/{id}`; the item key is `epic`, `user_story`, `task` or `issue`. */
  function routeAttributeValues(method: string, path: string, body: unknown, userId: number): Reply | undefined {
    const match = /^\/(epics|userstories|tasks|issues)\/custom-attributes-values\/(\d+)$/.exec(path);
    if (!match) return undefined;
    const { itemType, valuesField: itemField } = ITEM_KINDS[match[1] as ItemSegment];
    const item = itemsOf(itemType).find((i) => i.id === Number(match[2]) && visibleProject(i.project, userId));
    const values = item && state.customAttributeValues.find((v) => v.itemType === itemType && v.item === item.id);
    if (!item || !values) throw notFound();
    const json = () => ({ attributes_values: values.attributes_values, version: values.version, [itemField]: item.id });
    if (method === 'GET') return { status: 200, body: json() };
    if (method !== 'PATCH') return undefined;

    const data = requireObject(body);
    const errors: Record<string, string[]> = {};
    unknownFields(data, { attributes_values: true, version: true, [itemField]: true }, errors);
    const next = data.attributes_values;
    if (next !== undefined) {
      if (typeof next !== 'object' || next === null || Array.isArray(next)) {
        errors.attributes_values = ['Invalid content. It must be {"key": "value",...}'];
      } else {
        // Keys must be ids of this item type's custom attributes in the item's project.
        const ids = state.customAttributes.filter((a) => a.project === item.project && a.itemType === itemType).map((a) => String(a.id));
        if (Object.keys(next).some((key) => !ids.includes(key))) errors.attributes_values = ['It contain invalid custom fields.'];
      }
    }
    if (Object.keys(errors).length > 0) throw fieldErrors(errors);

    // OCC like the items: `version` required; a stale one fails only if the values changed since then.
    const version = data.version ?? null;
    if (version !== null && !Number.isInteger(version)) throw new HttpError(400, { version: 'The version must be an integer' });
    if (version === null || (version as number) < 0 || (version as number) > values.version) {
      throw new HttpError(400, { version: 'The version parameter is not valid' });
    }
    const history = valuesHistory.get(values) ?? [];
    const changedSince = history.slice(Math.max(0, history.length - (values.version - (version as number)))).some(Boolean);
    if (changedSince && next !== undefined) throw new HttpError(400, { version: "The version doesn't match with the current one" });
    saveAttributeValues(values, (next as Record<string, unknown> | undefined) ?? values.attributes_values);
    return { status: 200, body: json() };
  }

  function addEpicRelatedUserStory(epic: number, userStory: number): FakeEpicRelatedUserStory {
    const order = state.epicRelatedUserStories.filter((link) => link.epic === epic).length + 1;
    const link: FakeEpicRelatedUserStory = { epic, user_story: userStory, order };
    state.epicRelatedUserStories.push(link);
    return link;
  }

  function historyKind(item: FakeHistoryItem): FakeHistoryKind {
    if (state.userStories.includes(item as FakeUserStory)) return 'userstory';
    if (state.tasks.includes(item as FakeTask)) return 'task';
    if (state.issues.includes(item as FakeIssue)) return 'issue';
    throw new Error('fake taiga: addHistory takes a user story, task or issue of the fake');
  }

  function addHistory(item: FakeHistoryItem, change: { at: string; diff?: FakeHistoryEntry['diff']; values?: FakeHistoryEntry['values']; comment?: string; user?: number }): FakeHistoryEntry {
    const entry: FakeHistoryEntry = {
      id: randomUUID(),
      kind: historyKind(item),
      item: item.id,
      user: change.user ?? user.id,
      created_at: change.at,
      diff: change.diff ?? {},
      values: change.values ?? {},
      comment: change.comment ?? '',
    };
    state.history.push(entry);
    if (Date.parse(change.at) > Date.parse(item.modified_date)) item.modified_date = change.at;
    return entry;
  }

  function addStatusChange(item: FakeHistoryItem, change: { at: string; from: string | null; to: string; comment?: string; user?: number }): FakeHistoryEntry {
    const kind = historyKind(item);
    const statuses: { id: number; project: number; name: string }[] =
      kind === 'userstory' ? state.storyStatuses : kind === 'task' ? state.taskStatuses : state.issueStatuses;
    const byName = (name: string | null) => {
      if (name === null) return null;
      const status = statuses.find((s) => s.project === item.project && s.name === name);
      if (!status) throw new Error(`fake taiga: no ${kind} status "${name}" in project ${item.project}`);
      return status;
    };
    const from = byName(change.from);
    const to = byName(change.to)!;
    const names = Object.fromEntries([from, to].filter((s) => s !== null).map((s) => [String(s.id), s.name]));
    return addHistory(item, { at: change.at, diff: { status: [from?.id ?? null, to.id] }, values: { status: names }, comment: change.comment, user: change.user });
  }

  function addMilestoneChange(item: FakeHistoryItem, change: { at: string; from: FakeMilestone | null; to: FakeMilestone | null }): FakeHistoryEntry {
    const names = Object.fromEntries([change.from, change.to].filter((m) => m !== null).map((m) => [String(m.id), m.name]));
    return addHistory(item, { at: change.at, diff: { milestone: [change.from?.id ?? null, change.to?.id ?? null] }, values: { milestone: names } });
  }

  function addDescriptionChange(item: FakeHistoryItem, change: { at: string; from: string; to: string }): FakeHistoryEntry {
    const html = (text: string) => (text === '' ? '' : `<p>${text}</p>`);
    return addHistory(item, { at: change.at, diff: { description: [change.from, change.to], description_html: [html(change.from), html(change.to)] } });
  }

  /**
   * `values_diff` as taiga-back renders it from `diff` and `values` (HistoryEntry.values_diff): an id field listed in
   * `values` becomes its names, a description becomes `description_diff` (null, an HTML diff), other fields stay raw.
   */
  function historyValuesDiff(entry: FakeHistoryEntry): Json {
    const result: Json = {};
    for (const [key, [before, after]] of Object.entries(entry.diff)) {
      if (['watchers', 'description_diff', 'content_diff', 'blocked_note_diff'].includes(key)) continue;
      if (['description', 'content', 'blocked_note'].includes(key)) {
        if (before !== after) result[`${key}_diff`] = [null, `<del>${String(before ?? '')}</del><ins>${String(after ?? '')}</ins>`];
      } else if (entry.values[key]) {
        result[key] = [before, after].map((id) => entry.values[key]![String(id)] ?? null);
      } else {
        result[key] = [before, after];
      }
    }
    return result;
  }

  /** An entry as taiga-back's HistoryEntrySerializer renders it (taiga/projects/history/serializers.py). */
  function historyJson(entry: FakeHistoryEntry): Json {
    const author = state.users.find((u) => u.id === entry.user)!;
    const model = { userstory: 'userstories.userstory', task: 'tasks.task', issue: 'issues.issue' }[entry.kind];
    return {
      id: entry.id,
      user: { pk: author.id, username: author.username, name: author.username, photo: null, is_active: true, gravatar_id: '' },
      created_at: entry.created_at,
      type: 1,
      key: `${model}:${entry.item}`,
      diff: entry.diff,
      snapshot: null,
      values: entry.values,
      values_diff: historyValuesDiff(entry),
      comment: entry.comment,
      comment_html: entry.comment === '' ? '' : `<p>${entry.comment}</p>`,
      delete_comment_date: null,
      delete_comment_user: null,
      edit_comment_date: null,
      is_hidden: false,
      is_snapshot: false,
    };
  }

  /**
   * GET /history/{userstory|task|issue}/{id}: taiga-back's HistoryViewSet.retrieve (taiga/projects/history/api.py), the
   * item's "change" entries (comments included), newest first; 404 when the item is not visible.
   */
  function routeHistory(req: IncomingMessage, method: string, path: string, query: URLSearchParams, userId: number): Reply | undefined {
    const match = /^\/history\/(userstory|task|issue)\/(\d+)$/.exec(path);
    if (method !== 'GET' || !match) return undefined;
    const kind = match[1] as FakeHistoryKind;
    const id = Number(match[2]);
    const items: FakeHistoryItem[] = kind === 'userstory' ? state.userStories : kind === 'task' ? state.tasks : state.issues;
    const item = items.find((candidate) => candidate.id === id);
    if (!item || !visibleProject(item.project, userId)) throw notFound();
    const entries = state.history
      .filter((entry) => entry.kind === kind && entry.item === id)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    return paginate(req, query, entries.map(historyJson));
  }

  /** Applies changes, records the fields that really changed and bumps the version, like a Taiga save. */
  function saveEdit(item: FakeItem | FakeWikiPage, changes: Json): void {
    const target = item as unknown as Json;
    const modified: string[] = [];
    for (const [field, value] of Object.entries(changes)) {
      const next = field === 'tags' ? (value as string[]).map((t) => t.toLowerCase()) : value;
      if (JSON.stringify(target[field]) !== JSON.stringify(next)) modified.push(field);
      target[field] = next;
    }
    editHistory.set(item, [...(editHistory.get(item) ?? []), modified]);
    item.version += 1;
  }

  function editItem<T extends FakeItem>(item: T, changes: Partial<Omit<T, 'id' | 'ref' | 'version' | 'project'>>): void {
    saveEdit(item, changes as Json);
  }

  function editWikiPage(page: FakeWikiPage, changes: Partial<Pick<FakeWikiPage, 'content' | 'slug'>>): void {
    saveEdit(page, changes as Json);
  }

  /** PATCH /wiki/{id} (docs §32.4): `content`/`slug`/`watchers`, OCC `version` like items. */
  function patchWikiPage(id: number, body: unknown, userId: number): Reply {
    const page = state.wikiPages.find((p) => p.id === id && visibleProject(p.project, userId));
    if (!page) throw notFound();
    const data = requireObject(body);
    const errors: Record<string, string[]> = {};
    unknownFields(data, { content: true, slug: true, watchers: true, version: true }, errors);
    if (data.content !== undefined && typeof data.content !== 'string') errors.content = ['Not a valid string.'];
    if (data.slug !== undefined && (typeof data.slug !== 'string' || data.slug === '')) errors.slug = ['This field is required.'];
    if (Object.keys(errors).length > 0) throw fieldErrors(errors);
    checkVersion(page, data);
    const { version: _version, watchers: _watchers, ...changes } = data;
    saveEdit(page, changes);
    return { status: 200, body: { ...page } };
  }

  /**
   * Validates a create (POST, no `existing`) or edit (PATCH) payload of an epic, user story or task.
   * Required fields only apply to creation; `version` only to edits.
   */
  function validateItemPayload(body: unknown, allowed: Record<string, true>, userId: number, existing?: FakeItem): { data: Json; tags: string[] | undefined } {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw fieldErrors({ non_field_errors: ['Invalid data'] });
    }
    const data = body as Json;
    const errors: Record<string, string[]> = {};
    for (const field of Object.keys(data)) {
      if (!Object.hasOwn(allowed, field) && !(existing && field === 'version')) {
        errors[field] = ['Unknown field (the fake Taiga rejects unknown fields).'];
      }
    }
    if (data.project === undefined) {
      if (!existing) errors.project = ['This field is required.'];
    } else if (!Number.isInteger(data.project) || !visibleProject(data.project, userId)) {
      errors.project = [`Invalid pk "${String(data.project)}" - object does not exist.`];
    }
    if (data.subject === undefined) {
      if (!existing) errors.subject = ['This field is required.'];
    } else if (typeof data.subject !== 'string' || data.subject.trim() === '') errors.subject = ['This field is required.'];
    else if (data.subject.length > 500) errors.subject = ['Ensure this value has at most 500 characters.'];
    if (data.description !== undefined && typeof data.description !== 'string') errors.description = ['Not a valid string.'];
    const points = data.points;
    if (points !== undefined && (typeof points !== 'object' || points === null || Array.isArray(points) || !Object.values(points).every(Number.isInteger))) {
      errors.points = ['Points must be a dictionary of role id → points id (fake wording).'];
    }
    // Issue value ids (`status`, `type`, `severity`, `priority`) must exist; their project is checked after validation.
    for (const [field, list] of allowed === ISSUE_FIELDS ? Object.entries(ISSUE_VALUE_LISTS) : []) {
      const id = data[field];
      if (id !== undefined && id !== null && !(state[list] as FakeIssueValue[]).some((v) => v.id === id)) {
        errors[field] = [`Invalid pk "${String(id)}" - object does not exist.`];
      }
    }
    if (data.user_story !== undefined && data.user_story !== null) {
      const projectId = existing?.project ?? data.project;
      if (!state.userStories.some((s) => s.id === data.user_story && s.project === projectId)) {
        errors.user_story = [`Invalid pk "${String(data.user_story)}" - object does not exist.`];
      }
    }
    if (data.milestone !== undefined && data.milestone !== null) {
      const projectId = existing?.project ?? data.project;
      if (!state.milestones.some((m) => m.id === data.milestone && m.project === projectId)) {
        errors.milestone = [`Invalid pk "${String(data.milestone)}" - object does not exist.`];
      }
    }
    let tags: string[] | undefined;
    if (data.tags !== undefined) {
      try {
        tags = validateTags(data.tags);
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        Object.assign(errors, error.reply.body);
      }
    }
    if (Object.keys(errors).length > 0) throw fieldErrors(errors);
    return { data, tags };
  }

  /** Taiga OCC (docs §1.2, taiga-back OCCResourceMixin): stale versions only fail when the same fields changed. */
  function checkVersion(item: FakeItem | FakeWikiPage, data: Json): void {
    const raw = data.version;
    if (raw !== undefined && raw !== null && !Number.isInteger(raw)) {
      throw new HttpError(400, { version: 'The version must be an integer' });
    }
    const version = (raw ?? null) as number | null;
    if (version === null || version < 0 || version > item.version) {
      throw new HttpError(400, { version: 'The version parameter is not valid' });
    }
    if (version === item.version) return;
    const history = editHistory.get(item) ?? [];
    const modified = new Set(history.slice(Math.max(0, history.length - (item.version - version))).flat());
    if (Object.keys(data).some((field) => field !== 'version' && modified.has(field))) {
      throw new HttpError(400, { version: "The version doesn't match with the current one" });
    }
  }

  function patchItem(item: FakeItem, body: unknown, allowed: Record<string, true>, userId: number): Json {
    const { data, tags } = validateItemPayload(body, allowed, userId, item);
    checkVersion(item, data);
    const { version: _version, ...changes } = data;
    if (tags !== undefined) changes.tags = tags;
    saveEdit(item, changes);
    return itemJson(item);
  }

  // --- Issues (spec #35): the project's issue values, and issues created/edited with ids of those values ---

  /** An issue value id of a valid payload that belongs to another project is a 403 (`pre_conditions_on_save`). */
  function checkIssueValueProjects(data: Json, projectId: number): void {
    for (const [field, list] of Object.entries(ISSUE_VALUE_LISTS)) {
      const value = (state[list] as FakeIssueValue[]).find((v) => v.id === data[field]);
      if (value && value.project !== projectId) {
        throw new HttpError(403, { _error_message: `You don't have permissions to set this ${field} to this issue.`, _error_type: 'taiga.base.exceptions.PermissionDenied' });
      }
    }
  }

  /** An issue as taiga-back serializes it: itemJson with the name of its own status. */
  function issueJson(issue: FakeIssue): Json {
    const status = state.issueStatuses.find((s) => s.id === issue.status);
    return { ...itemJson(issue), status_extra_info: { name: status?.name ?? null, is_closed: issue.is_closed } };
  }

  function routeIssues(req: IncomingMessage, method: string, path: string, query: URLSearchParams, body: unknown, userId: number): Reply | undefined {
    const lists: Record<string, keyof typeof TEMPLATE_ISSUE_VALUES | 'issueStatuses'> = {
      '/issue-statuses': 'issueStatuses',
      '/issue-types': 'issueTypes',
      '/severities': 'severities',
      '/priorities': 'priorities',
    };
    const list = Object.hasOwn(lists, path) ? lists[path]! : undefined;
    if (list && method === 'GET') {
      const projectId = queryNumber(query, 'project');
      const values = (state[list] as FakeIssueValue[])
        .filter((v) => visibleProject(v.project, userId) && (projectId === undefined || v.project === projectId))
        .sort((a, b) => a.order - b.order);
      return paginate(req, query, values.map((value) => ({ ...value })));
    }

    if (path === '/issues') {
      if (method === 'GET') {
        const projectId = queryNumber(query, 'project');
        const issues = state.issues.filter((i) => visibleProject(i.project, userId) && (projectId === undefined || i.project === projectId) && hasTags(i, query));
        return paginate(req, query, issues.map((issue) => listJson(issueJson(issue))));
      }
      if (method === 'POST') {
        const { data, tags } = validateItemPayload(body, ISSUE_FIELDS, userId);
        checkIssueValueProjects(data, data.project as number);
        const issue = addIssue({
          project: data.project as number,
          subject: data.subject as string,
          description: (data.description as string | undefined) ?? '',
          tags: tags ?? [],
          ...(typeof data.type === 'number' && { type: data.type }),
          ...(typeof data.severity === 'number' && { severity: data.severity }),
          ...(typeof data.priority === 'number' && { priority: data.priority }),
          ...(typeof data.status === 'number' && { status: data.status }),
        });
        for (const field of ['assigned_to', 'milestone'] as const) {
          if (data[field] !== undefined) (issue as unknown as Json)[field] = data[field];
        }
        return { status: 201, body: issueJson(issue) };
      }
    }

    const one = /^\/issues\/(\d+)$/.exec(path);
    if (one && method === 'GET') {
      const issue = state.issues.find((i) => i.id === Number(one[1]) && visibleProject(i.project, userId));
      if (!issue) throw notFound();
      return { status: 200, body: issueJson(issue) };
    }
    if (one && method === 'PATCH') {
      const issue = state.issues.find((i) => i.id === Number(one[1]) && visibleProject(i.project, userId));
      if (!issue) throw notFound();
      const { data, tags } = validateItemPayload(body, ISSUE_FIELDS, userId, issue);
      checkIssueValueProjects(data, issue.project);
      checkVersion(issue, data);
      const { version: _version, ...changes } = data;
      if (tags !== undefined) changes.tags = tags;
      if (typeof data.status === 'number') {
        const closed = state.issueStatuses.find((s) => s.id === data.status)!.is_closed;
        Object.assign(changes, { is_closed: closed, finished_date: closed ? (issue.is_closed ? issue.finished_date : new Date().toISOString()) : null });
      }
      saveEdit(issue, changes);
      return { status: 200, body: issueJson(issue) };
    }
    return undefined;
  }

  /**
   * PATCH /userstories/{id}: like patchItem, plus what taiga-back does with a story's `status` (closing or reopening
   * it, `finish_date` set on closing) and a `comment` (kept in the history, not on the story; the save still bumps
   * `version`).
   */
  function patchStory(story: FakeUserStory, body: unknown, userId: number): Json {
    const { data, tags } = validateItemPayload(body, USER_STORY_FIELDS, userId, story);
    const status = data.status === undefined ? undefined : state.storyStatuses.find((s) => s.id === data.status && s.project === story.project);
    if (data.status !== undefined && !status) throw fieldErrors({ status: [`Invalid pk "${String(data.status)}" - object does not exist.`] });
    checkVersion(story, data);
    const { version: _version, comment, ...changes } = data;
    if (tags !== undefined) changes.tags = tags;
    if (status) {
      const finishDate = status.is_closed ? (story.is_closed ? story.finish_date : new Date().toISOString()) : null;
      Object.assign(changes, { status_name: status.name, is_closed: status.is_closed, finish_date: finishDate });
    }
    saveEdit(story, changes);
    if (typeof comment === 'string' && comment !== '') state.comments.push({ itemType: 'userstory', item: story.id, user: userId, comment });
    return itemJson(story);
  }

  /**
   * PATCH /tasks/{id}: like patchItem, plus what taiga-back does with a task's `status` (closing or reopening it,
   * `finished_date` set on closing) and a `comment` (kept in the history, not on the task).
   */
  function patchTask(task: FakeTask, body: unknown, userId: number): Json {
    const { data, tags } = validateItemPayload(body, TASK_FIELDS, userId, task);
    const status = data.status === undefined ? undefined : state.taskStatuses.find((s) => s.id === data.status && s.project === task.project);
    if (data.status !== undefined && !status) throw fieldErrors({ status: [`Invalid pk "${String(data.status)}" - object does not exist.`] });
    checkVersion(task, data);
    const { version: _version, comment, ...changes } = data;
    if (tags !== undefined) changes.tags = tags;
    if (status) {
      const finishedDate = status.is_closed ? (task.is_closed ? task.finished_date : new Date().toISOString()) : null;
      Object.assign(changes, { status_name: status.name, is_closed: status.is_closed, finished_date: finishedDate });
    }
    saveEdit(task, changes);
    if (typeof comment === 'string' && comment !== '') state.comments.push({ itemType: 'task', item: task.id, user: userId, comment });
    return itemJson(task);
  }

  /**
   * An item as taiga-back serializes it: tags as [name, color] pairs, plus the embedded project and status
   * (`project_extra_info`, `status_extra_info`). Status names follow the default templates: a closed story is `Done`,
   * a closed task or epic `Closed`, anything open `New`; a story's `status_name` overrides them.
   */
  function itemJson(item: FakeItem): Json {
    const project = state.projects.find((p) => p.id === item.project)!;
    const closed = item.is_closed === true;
    const { status_name: statusName, ...fields } = item as typeof item & { status_name?: string | null };
    const defaultName = closed ? ('finish_date' in item ? 'Done' : 'Closed') : 'New';
    return {
      ...fields,
      tags: item.tags.map((t) => [t, null]),
      project_extra_info: { id: project.id, slug: project.slug, name: project.name },
      status_extra_info: { name: statusName ?? defaultName, is_closed: closed },
      ...(state.userStories.includes(item as FakeUserStory) && { epics: storyEpicsJson(item.id) }),
    };
  }

  /**
   * The epics a story embeds (taiga-back `attach_epics`: a json_agg of `{ id, ref, subject, color, project }` ordered
   * by project name and epic ref; null when the story is linked to none).
   */
  function storyEpicsJson(storyId: number): Json[] | null {
    const epics = state.epicRelatedUserStories
      .filter((link) => link.user_story === storyId)
      .map((link) => state.epics.find((epic) => epic.id === link.epic)!)
      .sort((a, b) => a.ref - b.ref);
    if (epics.length === 0) return null;
    return epics.map((epic) => {
      const project = state.projects.find((p) => p.id === epic.project)!;
      return { id: epic.id, ref: epic.ref, subject: epic.subject, color: '#A9AABC', project: { id: project.id, name: project.name, slug: project.slug } };
    });
  }

  /** An item as taiga-back's list serializers return it: its detail without `description`. */
  function listJson(item: Json): Json {
    const { description: _description, ...listed } = item;
    return listed;
  }

  /** The assignee filter on stories (`assigned_users`, checked against a Taiga 6 instance). */
  function isAssigned(story: FakeUserStory, query: URLSearchParams): boolean {
    const assignee = query.get('assigned_users');
    return assignee === null || story.assigned_users.includes(Number(assignee));
  }

  /**
   * taiga-back's TagsFilter (taiga/base/filters.py): `tags=a,b` keeps items carrying ANY listed tag (OR of
   * `tags__contains=[tag]`, exact match: tags are stored lowercased, the query is not lowercased). taiga-back has it in
   * the `filter_backends` of epics, user stories and tasks alike: taiga/projects/{epics,userstories,tasks}/api.py.
   */
  function hasTags(item: FakeItem, query: URLSearchParams): boolean {
    const wanted = query.get('tags');
    if (!wanted) return true;
    return wanted.split(',').some((tag) => item.tags.includes(tag));
  }

  function queryNumber(query: URLSearchParams, name: string): number | undefined {
    return query.has(name) ? Number(query.get(name)) : undefined;
  }

  function routeStoriesAndTasks(req: IncomingMessage, method: string, path: string, query: URLSearchParams, body: unknown, userId: number): Reply | undefined {
    const statusLists: Record<string, { project: number; order: number }[]> = { '/userstory-statuses': state.storyStatuses, '/task-statuses': state.taskStatuses };
    if (method === 'GET' && statusLists[path]) {
      const projectId = queryNumber(query, 'project');
      const statuses = statusLists[path]
        .filter((s) => visibleProject(s.project, userId) && (projectId === undefined || s.project === projectId))
        .sort((a, b) => a.order - b.order);
      return paginate(req, query, statuses);
    }

    if (path === '/userstories') {
      if (method === 'GET') {
        const projectId = queryNumber(query, 'project');
        const stories = state.userStories.filter(
          (s) => visibleProject(s.project, userId) && (projectId === undefined || s.project === projectId) && hasTags(s, query) && isAssigned(s, query),
        );
        return paginate(req, query, stories.map((story) => listJson(itemJson(story))));
      }
      if (method === 'POST') {
        const { data, tags } = validateItemPayload(body, USER_STORY_FIELDS, userId);
        const story = addUserStory({
          project: data.project as number,
          subject: data.subject as string,
          description: (data.description as string | undefined) ?? '',
          tags: tags ?? [],
        });
        for (const field of ['status', 'assigned_to', 'assigned_users', 'milestone', 'points', 'due_date'] as const) {
          if (data[field] !== undefined) (story as unknown as Json)[field] = data[field];
        }
        // taiga-back names the status and closes the story by it, and sums the points of the computable roles.
        const status = state.storyStatuses.find((s) => s.id === data.status && s.project === story.project);
        if (status) Object.assign(story, { status_name: status.name, is_closed: status.is_closed, finish_date: status.is_closed ? new Date().toISOString() : null });
        const values = Object.entries(story.points).flatMap(([role, point]) =>
          state.roles.find((r) => r.id === Number(role))?.computable ? [state.points.find((p) => p.id === point)?.value ?? null] : [],
        );
        if (values.some((value) => value !== null)) story.total_points = values.reduce<number>((sum, value) => sum + (value ?? 0), 0);
        return { status: 201, body: itemJson(story) };
      }
    }

    if (path === '/tasks') {
      if (method === 'GET') {
        const projectId = queryNumber(query, 'project');
        const storyId = queryNumber(query, 'user_story');
        const assignee = queryNumber(query, 'assigned_to');
        const tasks = state.tasks.filter(
          (task) =>
            visibleProject(task.project, userId) &&
            (projectId === undefined || task.project === projectId) &&
            (storyId === undefined || task.user_story === storyId) &&
            (assignee === undefined || task.assigned_to === assignee) &&
            hasTags(task, query),
        );
        return paginate(req, query, tasks.map((task) => listJson(itemJson(task))));
      }
      if (method === 'POST') {
        const { data, tags } = validateItemPayload(body, TASK_FIELDS, userId);
        const task = addTask({
          project: data.project as number,
          user_story: (data.user_story as number | null | undefined) ?? undefined,
          subject: data.subject as string,
          description: (data.description as string | undefined) ?? '',
          tags: tags ?? [],
        });
        for (const field of ['status', 'assigned_to', 'milestone', 'due_date'] as const) {
          if (data[field] !== undefined) (task as unknown as Json)[field] = data[field];
        }
        const status = state.taskStatuses.find((s) => s.id === data.status && s.project === task.project);
        if (status) Object.assign(task, { status_name: status.name, is_closed: status.is_closed, finished_date: status.is_closed ? new Date().toISOString() : null });
        return { status: 201, body: itemJson(task) };
      }
    }

    const itemPath = /^\/(epics|userstories|tasks)\/(\d+)$/.exec(path);
    if (itemPath && method === 'GET') {
      const item = itemsOf(ITEM_KINDS[itemPath[1] as ItemSegment].itemType).find((i) => i.id === Number(itemPath[2]) && visibleProject(i.project, userId));
      if (!item) throw notFound();
      return { status: 200, body: itemJson(item) };
    }
    if (itemPath && method === 'PATCH') {
      const { itemType, fields } = ITEM_KINDS[itemPath[1] as ItemSegment];
      const item = itemsOf(itemType).find((i) => i.id === Number(itemPath[2]) && visibleProject(i.project, userId));
      if (!item) throw notFound();
      if (itemType === 'userstory') return { status: 200, body: patchStory(item as FakeUserStory, body, userId) };
      if (itemType === 'task') return { status: 200, body: patchTask(item as FakeTask, body, userId) };
      return { status: 200, body: patchItem(item, body, fields, userId) };
    }

    const related = /^\/epics\/(\d+)\/related_userstories$/.exec(path);
    if (related) {
      const epic = state.epics.find((e) => e.id === Number(related[1]) && visibleProject(e.project, userId));
      if (!epic) throw notFound();
      if (method === 'GET') {
        return paginate(req, query, state.epicRelatedUserStories.filter((link) => link.epic === epic.id));
      }
      if (method === 'POST') {
        if (typeof body !== 'object' || body === null || Array.isArray(body)) throw fieldErrors({ non_field_errors: ['Invalid data'] });
        const data = body as Json;
        const errors: Record<string, string[]> = {};
        for (const field of Object.keys(data)) {
          if (!Object.hasOwn(RELATED_USER_STORY_FIELDS, field)) errors[field] = ['Unknown field (the fake Taiga rejects unknown fields).'];
        }
        if (data.epic === undefined) errors.epic = ['This field is required.'];
        else if (data.epic !== epic.id) errors.epic = [`Invalid pk "${String(data.epic)}" - must be the epic of the URL (fake wording).`];
        if (data.user_story === undefined) errors.user_story = ['This field is required.'];
        else if (!state.userStories.some((s) => s.id === data.user_story && visibleProject(s.project, userId))) {
          errors.user_story = [`Invalid pk "${String(data.user_story)}" - object does not exist.`];
        }
        if (Object.keys(errors).length > 0) throw fieldErrors(errors);
        if (state.epicRelatedUserStories.some((link) => link.epic === epic.id && link.user_story === data.user_story)) {
          throw fieldErrors({ non_field_errors: ['The fields user_story, epic must make a unique set.'] });
        }
        return { status: 201, body: addEpicRelatedUserStory(epic.id, data.user_story as number) };
      }
    }

    return undefined;
  }

  // taiga-back external_apps (api.py, services.py): authorize needs a user token, validate needs none, a user lists
  // and deletes only their own tokens.
  function validateApplicationToken(body: unknown): Reply {
    const data = requireObject(body);
    const found = state.applicationTokens.find(
      (t) => t.application === data.application && t.auth_code !== null && t.auth_code === data.auth_code && t.state === data.state,
    );
    if (!found) throw notFound();
    found.auth_code = null;
    if (found.token === null) {
      found.token = `application-${found.user}-${++tokenSeq}`;
      issuedTokens.push(found.token);
    }
    return { status: 200, body: { token: found.token } };
  }

  function routeApplicationTokens(req: IncomingMessage, method: string, path: string, query: URLSearchParams, body: unknown, userId: number): Reply | undefined {
    if (method === 'POST' && path === '/application-tokens/authorize') {
      const data = requireObject(body);
      const application = state.applications.find((a) => a.id === data.application);
      if (!application) throw notFound();
      let token = state.applicationTokens.find((t) => t.user === userId && t.application === application.id);
      if (!token) {
        token = { id: nextId++, user: userId, application: application.id, auth_code: null, state: null, token: null };
        state.applicationTokens.push(token);
      }
      token.auth_code = randomUUID();
      token.state = typeof data.state === 'string' ? data.state : null;
      return { status: 200, body: { state: token.state, auth_code: token.auth_code, next_url: `https://app.example.test/?auth_code=${token.auth_code}` } };
    }
    if (method === 'GET' && path === '/application-tokens') {
      const application = query.get('application');
      const own = state.applicationTokens.filter((t) => t.user === userId && (application === null || t.application === application));
      return paginate(req, query, own.map((t) => ({
        id: t.id,
        user: t.user,
        application: { id: t.application, name: state.applications.find((a) => a.id === t.application)?.name ?? null },
        auth_code: t.auth_code,
        next_url: null,
      })));
    }
    const one = /^\/application-tokens\/(\d+)$/.exec(path);
    if (one && method === 'DELETE') {
      const index = state.applicationTokens.findIndex((t) => t.id === Number(one[1]));
      if (index === -1) throw notFound();
      if (state.applicationTokens[index]!.user !== userId) throw permissionDenied();
      state.applicationTokens.splice(index, 1);
      return { status: 204, body: undefined };
    }
    return undefined;
  }

  function authenticate(req: IncomingMessage): number {
    const header = req.headers.authorization ?? '';
    const bearer = /^Bearer (.+)$/.exec(header);
    const application = /^Application (.+)$/.exec(header);
    const userId = bearer
      ? tokens.get(bearer[1]!)
      : application
        ? state.applicationTokens.find((t) => t.token !== null && t.token === application[1])?.user
        : undefined;
    if (userId === undefined) {
      throw new HttpError(401, { _error_message: 'Invalid token', _error_type: 'taiga.base.exceptions.NotAuthenticated' });
    }
    return userId;
  }

  function route(req: IncomingMessage, path: string, query: URLSearchParams, body: unknown): Reply {
    const method = req.method ?? 'GET';

    if (method === 'POST' && path === '/auth') {
      const data = (body ?? {}) as Json;
      if (data.type !== 'normal') throw fieldErrors({ type: ['Invalid auth type'] });
      const found = state.users.find((u) => u.username === data.username && u.password === data.password);
      if (!found) {
        throw new HttpError(401, {
          _error_message: 'No active account found with the given credentials',
          _error_type: 'taiga.base.exceptions.NotAuthenticated',
        });
      }
      return { status: 200, body: { id: found.id, username: found.username, ...issueTokens(found.id) } };
    }

    if (method === 'GET' && path === '/project-templates') {
      // AllowAny in taiga-back: no token needed.
      const templates = state.templates.map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        ...t.modules,
        default_owner_role: t.roles[0]!.slug,
        roles: t.roles.map((r, index) => ({ name: r.name, slug: r.slug, order: (index + 1) * 10, computable: true, permissions: [] })),
      }));
      return { status: 200, body: templates };
    }

    if (method === 'POST' && path === '/auth/refresh') return refreshAuth(body);
    if (method === 'POST' && path === '/application-tokens/validate') return validateApplicationToken(body);

    applyPendingExpiry();
    const userId = authenticate(req);

    if (method === 'GET' && path === '/projects/by_slug') {
      const project = state.projects.find((p) => p.slug === query.get('slug') && readableProject(p, userId));
      if (!project) throw notFound();
      return { status: 200, body: projectJson(project, userId) };
    }

    // taiga-back ResolverViewSet.list: an unfiltered lookup by slug, then the view_project check, so a private
    // project the user cannot see is a 403 while a free slug is a 404 (references/api.py, permissions.py). A numeric
    // `ref` adds the key of the first item of the project with that ref, looked up among the epics, then the user
    // stories, tasks and issues (`epic`, `us`, `task`, `issue`); none when no item has it.
    if (method === 'GET' && path === '/resolver') {
      const project = state.projects.find((p) => p.slug === query.get('project'));
      if (!project) throw notFound();
      if (!readableProject(project, userId)) throw permissionDenied();
      const result: Json = { project: project.id };
      const ref = query.get('ref');
      if (ref !== null && /^\d+$/.test(ref)) {
        const lists: [string, FakeItem[]][] = [['epic', state.epics], ['us', state.userStories], ['task', state.tasks], ['issue', state.issues]];
        for (const [key, items] of lists) {
          const found = items.find((item) => item.project === project.id && item.ref === Number(ref));
          if (found) {
            result[key] = found.id;
            break;
          }
        }
      }
      return { status: 200, body: result };
    }

    // taiga-back ProjectViewSet.list: the projects the user can view (members always, everyone for public ones),
    // filtered by `member=<user id>` (filter_fields `("member", "members")`), each with `i_am_admin`/`i_am_member`.
    if (method === 'GET' && path === '/projects') {
      const member = queryNumber(query, 'member');
      const projects = state.projects.filter((p) => readableProject(p, userId) && (member === undefined || p.members.includes(member)));
      return paginate(req, query, projects.map((project) => projectJson(project, userId)));
    }

    const bootstrapReply = bootstrapRoute(method, path, query, body, userId);
    if (bootstrapReply) return bootstrapReply;

    if (path === '/epics') {
      if (method === 'GET') {
        const projectId = queryNumber(query, 'project');
        const epics = state.epics
          .filter((e) => visibleProject(e.project, userId) && (projectId === undefined || e.project === projectId) && hasTags(e, query))
          .map((epic) => listJson(itemJson(epic)));
        return paginate(req, query, epics);
      }
      if (method === 'POST') return createEpic(body, userId);
    }

    const attachmentReply = routeAttachments(req, method, path, query, body, userId);
    if (attachmentReply) return attachmentReply;
    const valuesReply = routeAttributeValues(method, path, body, userId);
    if (valuesReply) return valuesReply;
    const reply =
      routeStoriesAndTasks(req, method, path, query, body, userId) ??
      routeMilestones(req, method, path, query, body, userId) ??
      routeIssues(req, method, path, query, body, userId) ??
      routeHistory(req, method, path, query, userId) ??
      routeApplicationTokens(req, method, path, query, body, userId);
    if (reply) return reply;
    throw notFound();
  }

  function takeIntercept(method: string, path: string): InterceptRule | undefined {
    const index = intercepts.findIndex(
      (r) => r.method === method && (typeof r.path === 'string' ? r.path === path : r.path.test(path)),
    );
    if (index === -1) return undefined;
    const rule = intercepts[index]!;
    if ((rule.after ?? 0) > 0) {
      rule.after! -= 1;
      return undefined;
    }
    rule.times = (rule.times ?? 1) - 1;
    if (rule.times <= 0) intercepts.splice(index, 1);
    return rule;
  }

  function runHooks(method: string, path: string): void {
    for (const hook of [...hooks]) {
      if (hook.method !== method || !(typeof hook.path === 'string' ? hook.path === path : hook.path.test(path))) continue;
      hook.times = (hook.times ?? 1) - 1;
      if (hook.times <= 0) hooks.splice(hooks.indexOf(hook), 1);
      hook.run();
    }
  }

  // --- Attachments (ticket #9): multipart upload, sha1/size computed from the bytes like taiga-back ---

  function addAttachment(input: Parameters<FakeTaiga['addAttachment']>[0]): FakeAttachment {
    const content = typeof input.content === 'string' ? Buffer.from(input.content) : input.content;
    const attachment: FakeAttachment = {
      id: ++nextId,
      project: input.project,
      objectType: input.objectType,
      object_id: input.object_id,
      name: input.name,
      size: content.length,
      sha1: createHash('sha1').update(content).digest('hex'),
      description: input.description ?? '',
      is_deprecated: false,
      from_comment: false,
      content,
    };
    state.attachments.push(attachment);
    return attachment;
  }

  /** Attachment detail object (docs §64), without the stored bytes. */
  function attachmentJson(attachment: FakeAttachment): Json {
    const { content: _content, objectType: _objectType, ...rest } = attachment;
    const file = `attachments/${attachment.id}/${attachment.name}`;
    return { ...rest, attached_file: file, url: `http://fake/media/${file}`, order: 0, thumbnail_card_url: null };
  }

  /** The epic, user story, task or wiki page an attachment hangs off. */
  function attachmentObject(type: FakeAttachmentObjectType, id: number): { project: number } | undefined {
    const objects: { id: number; project: number }[] = type === 'wiki' ? state.wikiPages : itemsOf(ITEM_KINDS[type].itemType);
    return objects.find((o) => o.id === id);
  }

  /** POST /{type}/attachments: taiga-back's AttachmentValidator + BaseAttachmentViewSet.pre_save. */
  function createAttachment(type: FakeAttachmentObjectType, body: unknown, userId: number): Reply {
    if (!(body instanceof MultipartForm)) throw fieldErrors({ attached_file: ['No file was submitted.'] });
    const errors: Record<string, string[]> = {};
    unknownFields({ ...body.fields, ...body.files }, ATTACHMENT_FIELDS, errors);
    const file = body.files.attached_file;
    if (!file) errors.attached_file = ['No file was submitted.'];
    const projectId = Number(body.fields.project);
    const objectId = Number(body.fields.object_id);
    if (body.fields.project === undefined) errors.project = ['This field is required.'];
    else if (!Number.isInteger(projectId) || !visibleProject(projectId, userId)) errors.project = [`Invalid pk "${body.fields.project}" - object does not exist.`];
    if (body.fields.object_id === undefined) errors.object_id = ['This field is required.'];
    else if (!Number.isInteger(objectId) || objectId < 0) errors.object_id = ['A valid integer is required.'];
    if (Object.keys(errors).length > 0) throw fieldErrors(errors);
    const object = attachmentObject(type, objectId);
    if (!object) throw new HttpError(400, { _error_message: "Object id issue doesn't exist", _error_type: 'taiga.base.exceptions.WrongArguments' });
    if (object.project !== projectId) {
      throw new HttpError(400, { _error_message: 'Project ID does not match between object and project', _error_type: 'taiga.base.exceptions.WrongArguments' });
    }
    const name = file!.filename.split(/[\\/]/).pop()!;
    const attachment = addAttachment({ project: projectId, objectType: type, object_id: objectId, name, content: file!.content, description: body.fields.description });
    attachment.is_deprecated = body.fields.is_deprecated?.toLowerCase() === 'true';
    attachment.from_comment = body.fields.from_comment?.toLowerCase() === 'true';
    return { status: 201, body: attachmentJson(attachment) };
  }

  function routeAttachments(req: IncomingMessage, method: string, path: string, query: URLSearchParams, body: unknown, userId: number): Reply | undefined {
    const match = /^\/(epics|userstories|tasks|issues|wiki)\/attachments$/.exec(path);
    if (!match) return undefined;
    const type = match[1] as FakeAttachmentObjectType;
    if (method === 'POST') return createAttachment(type, body, userId);
    if (method !== 'GET') return undefined;
    const projectId = queryNumber(query, 'project');
    const objectId = queryNumber(query, 'object_id');
    const list = state.attachments.filter(
      (a) =>
        a.objectType === type &&
        visibleProject(a.project, userId) &&
        (projectId === undefined || a.project === projectId) &&
        (objectId === undefined || a.object_id === objectId),
    );
    return paginate(req, query, list.map(attachmentJson));
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const at = performance.now();
    const url = new URL(req.url ?? '/', 'http://fake');
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const bytes = Buffer.concat(chunks);
    const contentType = req.headers['content-type'] ?? '';
    let reply: Reply;
    let body: unknown;
    if (settings.maxBodyBytes !== undefined && bytes.length > settings.maxBodyBytes) {
      // The reverse proxy refuses the request before Taiga sees it, with its own HTML page.
      requests.push({ method: req.method ?? 'GET', path: url.pathname.replace(/^\/api\/v1(?=\/)/, ''), query: url.searchParams, headers: req.headers, body: undefined, at });
      res.writeHead(413, { 'content-type': 'text/html' });
      res.end(NGINX_413);
      return;
    }
    if (/^multipart\/form-data\s*;/i.test(contentType)) {
      body = await parseMultipart(bytes, contentType);
    } else {
      const raw = bytes.toString('utf8');
      try {
        body = raw === '' ? undefined : JSON.parse(raw);
      } catch {
        body = raw;
      }
    }
    const path = url.pathname.startsWith('/api/v1/') ? url.pathname.slice('/api/v1'.length) : undefined;
    const method = req.method ?? 'GET';
    const request: RecordedRequest = { method, path: path ?? url.pathname, query: url.searchParams, headers: req.headers, body, at };
    requests.push(request);
    try {
      if (path === undefined) throw notFound();
      if (typeof body === 'string') throw new HttpError(400, { _error_message: 'JSON parse error' });
      runHooks(method, path);
      const rule = takeIntercept(method, path);
      const replyBody = rule?.bodyFrom ? rule.bodyFrom(request) : rule?.body;
      reply = rule ? { status: rule.status, body: replyBody, headers: rule.headers } : route(req, path, url.searchParams, body);
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      reply = error.reply;
    }
    res.writeHead(reply.status, { 'content-type': 'application/json', ...reply.headers });
    res.end(reply.body === undefined ? '' : JSON.stringify(reply.body));
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ _error_message: `fake taiga crashed: ${String(error)}` }));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}/api/v1`,
    state,
    requests,
    user,
    addProject,
    addEpic,
    addApplication: (name) => {
      const application = { id: randomUUID(), name };
      state.applications.push(application);
      return application;
    },
    settings,
    addUser,
    addCustomAttribute,
    editAttributeValues,
    addMembership,
    addWikiPage,
    addAttachment,
    intercept: (rule) => void intercepts.push({ ...rule }),
    addUserStory,
    addTask,
    addStatus,
    addMilestone,
    addIssue,
    addEpicRelatedUserStory,
    addHistory,
    addStatusChange,
    addMilestoneChange,
    addDescriptionChange,
    editItem,
    editWikiPage,
    onRequest: (hook) => void hooks.push({ ...hook }),
    issuedTokens,
    issueToken: () => issueTokens(user.id).auth_token,
    expireTokens: (options = {}) => {
      pendingExpiry = { after: options.after ?? 0, refresh: options.refresh ?? false };
    },
    close: () => {
      const { promise, resolve, reject } = Promise.withResolvers<void>();
      server.closeAllConnections();
      server.close((error) => (error ? reject(error) : resolve()));
      return promise;
    },
  };
}
