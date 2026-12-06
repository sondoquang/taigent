// CLI: argument parsing, wiring of Manifest → Taiga client → Planner → Executor, output and exit codes.

import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { parseArgs, type ParseArgsOptionsConfig, parseEnv } from 'node:util';
import { AdoptError, adoptItem, type AdoptParent } from './adopt.ts';
import { ManifestChangedError, readBacklogFile } from './backlog-write.ts';
import { describeBootstrapOperation, executeBootstrap, planBootstrap, readBootstrapRemote } from './bootstrap.ts';
import { localDay, parseDay } from './days.ts';
import { ExitCode } from './exit-codes.ts';
import { describeAppliedOperation, executePlan } from './executor.ts';
import { errorMessage } from './guards.ts';
import { legacyStoryCreatesError, unknownIssueValuesError, unresolvedOnCreateError, type Backlog } from './manifest/backlog.ts';
import { KEY_PATTERN, PROJECT_SLUG_PATTERN } from './manifest/conventions.ts';
import { ManifestError, type ManifestIssue } from './manifest/errors.ts';
import { manifestsRoot, projectLayout, type ProjectLayout } from './manifest/layout.ts';
import { readState } from './manifest/state.ts';
import { listProjectSlugs, loadManifests, type LoadedProject } from './manifest/manifests.ts';
import { hasStoredLogin, LOGIN_HINT, LoginError, normalizeApiUrl, removeLogin, StoredSession, storeLogin } from './login.ts';
import { checkMcp, McpCheckError, McpStartError, serveMcp, startProxy } from './mcp.ts';
import { readBacklogData } from './metrics/backlog.ts';
import { computeMetrics } from './metrics/compute.ts';
import { HistoryCacheError } from './metrics/history.ts';
import { readReleases } from './metrics/releases.ts';
import { ProjectNotFoundError, readSnapshot as readMetricsSnapshot } from './metrics/snapshot.ts';
import { formatMetricsText } from './metrics/text.ts';
import type { Action, PlanSummary, Result } from './operations.ts';
import {
  buildPlan,
  describePlanOperation,
  LegacyStoryCreateError,
  OnCreateValueError,
  RefMismatchError,
  UnknownIssueValueError,
  type BlockedItem,
  type Plan,
  type PlannedBacklog,
  type RemoteState,
} from './planner.ts';
import { PullError, pullItems, PullKeyError } from './pull.ts';
import { NOTIFY_KINDS, NotifyConfigError, type NotifyKind, notifyMessage, notifyRange, resolveTelegram, sendTelegram, TelegramError } from './notify.ts';
import { ask, askHidden, isTerminal, PromptCancelled } from './prompt.ts';
import { formatProjectDetailText, formatProjectsText, readProjectDetail, readProjects } from './projects.ts';
import { formatProjectReportText, readProjectReport } from './report.ts';
import { readBacklogRemote } from './remote.ts';
import {
  describeSprintAddOperation,
  describeSprintCreateOperation,
  executeSprintAdd,
  executeSprintCreate,
  formatSprintListText,
  planSprintAdd,
  planSprintCreate,
  readSprints,
  SprintError,
} from './sprint.ts';
import { buildPreview, loadReview, recordReview, renderPreviewMarkdown, REVIEW_FILE, ReviewError, type ReviewAction } from './review.ts';
import { formatSnapshotText, readSnapshot, summarizeSnapshot, writeSnapshot } from './snapshot.ts';
import { formatTicketContextText, readTicketContext } from './show.ts';
import { Secrets } from './secrets.ts';
import { checkInstall, type InstallCheck, mcpCheckTarget, type SetupClient, SetupError, setupProject, type SetupReport, type SetupStatus, setupUser, USER_CLIENTS } from './setup.ts';
import { compareSkills, SKILLS_SOURCE, SKILLS_TARGET, SkillsSourceMissingError, syncSkills } from './skills.ts';
import { TaigaAuthError, type TaigaAuthorizer, TaigaClient, TaigaConflictError, TaigaError } from './taiga/client.ts';
import { commentTicket, parseRef, setTicketDueDate, setTicketStatus, TicketError } from './ticket.ts';
import { CURRENT_SPRINT, dayRange, formatTicketsText, type NewWorkRequest, parseNewWork, readTickets, SprintNotFoundError } from './tickets.ts';
import { buildTrace, formatTraceText } from './trace.ts';
import { describeUploadOperation, executeUpload, planUpload, readUploadRemote, UploadTooLargeError } from './upload.ts';

const USAGE = `Usage: taigent <command> [--project <slug>] [options]

Commands:
  setup     Install the Taigent skills (stamped with this version) and the taiga MCP server (the global taigent mcp,
            no secrets) into the user config of every client found in your home directory: Claude Code, Codex, OMP;
            then log in when there is no login (in a terminal; else it says how), check the login and the taiga server
            entry it wrote (exit 5 when one fails, 2 when the entry's taigent is not on PATH); report skills older
            than this taigent and skills or servers installed both for you and in the working directory, with the
            copy each client uses (never removes one)
  setup --project  Install Taigent into the repository at the working directory, from this taigent: the Taigent
            skills, the vendored engineering skills (grill-me, tdd, to-spec, …; your own copy of one, without a taigent
            version, is kept) with their MIT notice, the taiga MCP server entries, the headless kit and the taigent
            devDependency from GitHub (github:sondoquang/taigent); then log in, check and report like setup (no MCP
            check before npm install)
  validate  Check manifests (and review.yaml) against the conventions, offline (all projects without --project)
  preview   Show the backlog as apply would write it, with its review (review.yaml), as one Markdown page; offline
  review approve|request-changes|comment|resolve <key> ...   Record the review of backlog item <key> in review.yaml,
            offline: \`approve <key>\` and \`request-changes <key> [-- <comment>]\` set the verdict on the item's
            current digest; \`comment <key> -- <text>\` adds a review comment, verdict unchanged;
            \`resolve <key> <comment-id> -- <reply>\` marks that comment resolved with your reply
  trace     The requirements traceability of --project, offline: each requirement of requirements.yaml with the
            backlog items it traces to (and their Taiga refs from state.json), the active requirements no backlog item
            covers, stories no requirement traces to, requirements planned before approval, open questions and pending
            change requests with the items they touch, and quality findings on each requirement's wording
  bootstrap Create or complete the Taiga project declared in project.yaml (requires --yes)
  plan      Show what apply would change on Taiga (exit 3 when there are changes)
  apply     Apply the manifest to Taiga (requires --yes)
  adopt     Write the hand-made epic, user story, task or issue #--ref of --project into backlog.yaml as backlog
            item --key, verbatim: a story under the manifest epic --epic, a task under the manifest story --story
            (plan then proposes adopting it: apply adds its src:<key> tag); reads Taiga, writes the manifest only
  pull      Write Taiga's values of backlog item --key, or of every item plan blocks, into backlog.yaml and make
            them its baseline in state.json (--keep-manifest: the baseline only, so apply writes the manifest's
            values); reads Taiga, writes local files only
  upload    Upsert the wiki pages and attachments declared in docs.yaml (requires --yes)
  tickets   List the tickets of --from to --to: in a kanban project your stories due in those days (plus those due
            before and not finished, when the days hold today), in a scrum project your stories
            in its sprints of those days; by progress group, with finishing day and due status, the plan of the
            remaining work of every planned ticket by working day, warnings and the re-plan of tickets at risk, and
            the sprints of those days you take part in
            (your stories and tasks, with every task of those stories and who does it); each project is marked scrum
            (run in sprints) or kanban; --sprint reports one sprint per scrum project; --eod plans from the next
            working day; --new plans new work with them and suggests its due date (read-only)
  projects  List the Taiga projects you are a member of, with admin rights and whether taiga/<slug>/ exists; with
            --project, that project's issue types, severities and priorities, and what an on_create may name:
            statuses, members, roles with points and the points scale, custom attributes (read-only)
  report    Progress of --project by sprint (stories, tasks and points done, blocked stories) and by epic, and its
            stories in no sprint (read-only)
  snapshot  Read every epic and every open story, task and issue of --project, hand-made ones too, with their full
            descriptions, into <manifests>/<slug>/snapshot.json (git-ignored; read-only on Taiga)
  metrics   Dashboard metrics of --project for every Role, from what Taiga holds now and the history of each item:
            per period (sprint, or week on a kanban project) throughput, lead time, cycle time, workload, blocked and
            overdue work; release burndown with the releases of project.yaml (read-only)
            Business Analyst: stories by status, and from backlog.yaml and review.yaml complete acceptance
            criteria, requirements coverage, items awaiting review or pending clarification
  sprint list    Every sprint (milestone) of --project with the refs and subjects of its user stories (read-only)
  sprint create  Create sprint --name from --from to --to in --project (requires --yes; unchanged when a sprint has
            that name and those days, an error when it has that name and other days)
  sprint add <ref>...  Put the user stories #<ref> of --project into sprint --name (requires --yes; unchanged when
            already in it)
  show <ref>    The full context of the user story, task or issue #<ref> of --project, assigned to anyone: status,
            assignees, due date, sprint, key, description, tasks or parent story, epics, custom attributes,
            attachments and comments (read-only)
  status <ref> <status>   Move your ticket or task #<ref> of --project to that status, e.g. \`status 84 --spent 3 Ready
            for test\` (writes at once); Ready for test, Done (story) and Closed (task) need its Spent Time (on Taiga
            already, or --spent) and, once its due date has passed, --reason; Done and Closed also --tested
  comment <ref> <text>    Add a comment to your ticket or task #<ref> of --project (writes at once)
  due <ref> <YYYY-MM-DD> [comment]  Set the due date of your ticket #<ref> of --project, with an optional comment giving
            the reason, in one write, e.g. \`due 84 2026-11-24 trùng ngày với #85\` (writes at once; nothing when
            it already has that due date and no comment is given)
  notify week|day|eod     Send to your Telegram chat the week (the whole plan and every warning), the day (today's
            plan, tickets to start today, Due today and Overdue) or the end-of-day reminder (unfinished planned tickets
            due by today with their re-plan, planned from the next working day; nothing when there are none);
            --dry-run prints the message instead
  skills sync   Copy the Taigent skills (taiga-*, ask-taigent, prd-to-taiga) from ${SKILLS_SOURCE} to ${SKILLS_TARGET} (run from the repository root)
  skills check  Compare them (exit 3 when the copies differ)
  login     Log in once, in your own terminal: the password is exchanged for a token kept in the OS credential
            store (Windows Credential Manager, macOS Keychain, Linux Secret Service), never stored itself
  logout    Delete the stored login (an application token is deleted on Taiga too)
  whoami    Show the Taiga user the credentials act as (TAIGA_* or the stored login), checked against Taiga
  mcp       Run the Taiga MCP server on stdin/stdout for an agent (.mcp.json, .codex/config.toml)

Options:
  --project <slug>  Taiga project slug; manifests are read from <manifests>/<slug>/ (optional for tickets, notify and projects)
  --project-name <text>  tickets: only the projects whose name contains <text> (any case), e.g. vigo; not with --project
  --from, --to      tickets: first and last day (YYYY-MM-DD, inclusive, local time zone); sprint create: the
                    sprint's first and last day
  --eod             tickets: plan from the next working day, as the end-of-day reminder does
  --sprint current|<name>  tickets: in each project run in sprints, only the stories and sprint work of its current
                    sprint (the latest one started by today) or of the sprint named <name> (needs --project); with
                    --project, the period is that sprint's days and --from/--to are not given
  --new <KEY>=<hours>[@<YYYY-MM-DD>]  tickets, repeatable: a story or task about to be created and assigned to you,
                    planned with your tickets: its suggested due date, the tickets due that day, and the re-plan of
                    the tickets it would push late
  --name <name>     sprint create, sprint add: the sprint's name
  --spent <hours>   status: write the hours you spent into the ticket's or task's Spent Time first (above 0, e.g. 3
                    or 1.5)
  --tested          status: confirm the ticket or task was tested and passed (needed to move a ticket to Done, a task
                    to Closed)
  --reason <text>   status: why the ticket or task is late, saved with the move as its comment (needed to move one
                    whose due date has passed into Ready for test, Done or Closed)
  --ref <n>, --key <KEY>  adopt: the Taiga ref of the hand-made item and the key of the new backlog item; pull: --key
                    only, the backlog item to pull (default: every blocked item)
  --epic <KEY>, --story <KEY>  adopt: the manifest parent of a user story (an epic) or of a task (a story)
  --keep-manifest   pull: leave backlog.yaml as it is and only set the baseline to Taiga's values
  --out <file>      preview: write the page (or the JSON) to this file instead of stdout
  --cache-dir <dir> metrics: keep the history of each item in this directory and read it again only for items
                    changed since (default: read every history, write nothing)
  --application <id>  login: store an application token of this Application (created by the instance admin)
                    instead of a refresh token
  --json            Machine-readable output on stdout
  --yes             Confirm writes (bootstrap, apply, upload, sprint create, sprint add)
  --dry-run         List the operations without writing anything (exit 3 when there are changes; setup: the files it
                    would write, no login or check); notify: print the message without sending it (exit 0)
  -h, --help        Show this help

Credentials: TAIGA_USERNAME + TAIGA_PASSWORD or TAIGA_TOKEN when set, else the stored login (taigent login).
Environment (a variable not set in the environment is read from ./.env):
  TAIGA_API_URL                    Taiga API base URL (includes /api/v1); with a stored login, must match it if set
  TAIGA_USERNAME, TAIGA_PASSWORD   Login; also the fallback when TAIGA_TOKEN is rejected
  TAIGA_TOKEN                      Access token used instead of username/password
  TAIGENT_MANIFESTS_DIR            Manifests root (default: ./taiga)
  TAIGENT_RETRY_UNIT_MS            Milliseconds per second of 429 backoff (default: 1000)
  TAIGENT_CREDENTIAL_STORE         Where login keeps its token: keyring (default) or file (plain JSON in the config
                                   directory, for machines without an OS credential store)
  TAIGENT_CONFIG_DIR               Config directory of the stored login (default: per-user, e.g. %APPDATA%\\taigent)
  TAIGENT_NOW                      tickets, notify: the instant used as now (ISO 8601 with offset, e.g.
                                   2026-11-19T10:00:00+07:00); default: the system clock
  TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID  notify: the bot and your chat; default: the Claude Code Telegram plugin's
                                   .env and its single paired user (access.json) in TELEGRAM_STATE_DIR
                                   (default: <CLAUDE_CONFIG_DIR or ~/.claude>/channels/telegram)

Exit codes: 0 ok/no changes, 1 internal error, 2 usage/config error (incl. changes without --yes, not logged in,
            metrics of an unknown project, review of an unknown key or comment), 3 plan/--dry-run/skills check has
            changes, 4 manifest invalid (pull: Taiga's values do not fit the manifest), 5 Taiga/network error (setup:
            login or MCP check), 6 plan/apply has blocked items`;

const COMMANDS = ['setup', 'validate', 'preview', 'review', 'trace', 'bootstrap', 'plan', 'apply', 'adopt', 'pull', 'upload', 'tickets', 'projects', 'report', 'snapshot', 'metrics', 'sprint', 'show', 'status', 'comment', 'due', 'notify', 'skills', 'login', 'logout', 'whoami', 'mcp'] as const;
/** Commands that work without --project. */
const PROJECTLESS: readonly Command[] = ['setup', 'validate', 'skills', 'tickets', 'projects', 'notify', 'login', 'logout', 'whoami', 'mcp'];

const SKILLS_ACTIONS = ['sync', 'check'] as const;
type SkillsAction = (typeof SKILLS_ACTIONS)[number];
const SPRINT_ACTIONS = ['list', 'create', 'add'] as const;
type SprintAction = (typeof SPRINT_ACTIONS)[number];
const REVIEW_ACTIONS = ['approve', 'request-changes', 'comment', 'resolve'] as const;
type ReviewActionName = (typeof REVIEW_ACTIONS)[number];
type Command = (typeof COMMANDS)[number];
/** Where `setup` installs: `user`, the user config of each client found in the home directory (the default); `project`, the repository at the working directory (`setup --project`). */
type SetupScope = 'user' | 'project';

/** Bad usage or configuration. Maps to ExitCode.Usage. */
class UsageError extends Error {}

/** How the text output names each kind of blocked item. */
const BLOCKED_LABEL: Record<BlockedItem['kind'], string> = { 'remote-edit': 'remote edit', 'both-edited': 'both edited', unknown: 'unknown' };

/** `apply --yes` refused because the plan blocks items. Maps to ExitCode.Blocked, kind `blocked`. */
class BlockedPlanError extends Error {
  readonly blocked: readonly BlockedItem[];

  constructor(blocked: readonly BlockedItem[]) {
    const items = blocked.map((item) => `${item.key} (${BLOCKED_LABEL[item.kind]}: ${Object.keys(item.fields).join(', ')})`);
    super(`refusing to apply: ${items.join('; ')} must be settled first; run taigent plan to see the baseline, Taiga's and the manifest's values. Nothing was written.`);
    this.blocked = blocked;
  }
}

/** The command as messages name it: `sprint create`, not `sprint`. */
function commandName(options: Options): string {
  return options.command === 'sprint' ? `sprint ${options.sprintAction}` : options.command;
}

interface Options {
  command: Command;
  /** Required by every command except those in PROJECTLESS. */
  project?: string;
  /** `tickets --project-name`: only the projects whose name contains it. */
  projectName?: string;
  /** Range commands (`tickets`): first and last day, YYYY-MM-DD; absent for `tickets --project --sprint`. */
  from?: string;
  to?: string;
  /** `tickets --sprint`: `current` or a sprint name. */
  sprint?: string;
  /** `skills` subcommand. */
  skillsAction?: SkillsAction;
  /** `sprint` subcommand, the sprint's name (`--name`, create/add) and the stories' refs (add). */
  sprintAction?: SprintAction;
  name?: string;
  refs?: number[];
  /** `show`: the item's ref; `status`, `comment`: the ticket's or task's ref; `due`: the ticket's ref; `adopt`: the hand-made item's ref (`--ref`). */
  ref?: number;
  /** `status`: the status name (its words joined by spaces); `comment`, `due`: the comment text. */
  text?: string;
  /** `due`: the new due date, YYYY-MM-DD. */
  dueDate?: string;
  /** `tickets --eod`: plan from the next working day, as the end-of-day reminder does. */
  eod: boolean;
  /** `status --spent`: hours to write into the ticket's Spent Time. */
  spent?: number;
  /** `status --tested`: the ticket was tested and passed. */
  tested: boolean;
  /** `status --reason`: why the ticket is late, saved with the move. */
  reason?: string;
  /** `tickets --new`: new work to plan with the tickets. */
  newWork?: NewWorkRequest[];
  /** `adopt`: key of the new backlog item (`--key`); `pull`: the backlog item to pull, absent for every blocked one. */
  key?: string;
  /** `adopt`: the manifest parent of the new backlog item (`--epic` for a story, `--story` for a task). */
  parent?: AdoptParent;
  /** `pull`: set the baseline only (`--keep-manifest`). */
  keepManifest: boolean;
  /** `notify`: which message. */
  notifyKind?: NotifyKind;
  /** `login`: Application id for an application token. */
  application?: string;
  /** `preview`: file to write instead of stdout. */
  out?: string;
  /** `metrics`: directory of the history cache. */
  cacheDir?: string;
  /** `review`: what to record. */
  review?: ReviewAction;
  /** `setup`: where it installs. */
  setupScope?: SetupScope;
  json: boolean;
  yes: boolean;
  dryRun: boolean;
}

/** One CLI run: its options, environment, working directory, and the secrets none of its output may show. */
interface Run {
  options: Options;
  env: NodeJS.ProcessEnv;
  cwd: string;
  secrets: Secrets;
}

/** Every write to stdout goes through here (and every write to stderr through `printError`), redacted. */
function print(run: Run, text: string): void {
  process.stdout.write(run.secrets.redact(text));
}

function printError(secrets: Secrets, text: string): void {
  process.stderr.write(secrets.redact(text));
}

/** The options of every command, for `parseArgs`. */
const OPTIONS = {
  project: { type: 'string' },
  'project-name': { type: 'string' },
  from: { type: 'string' },
  to: { type: 'string' },
  name: { type: 'string' },
  application: { type: 'string' },
  out: { type: 'string' },
  ref: { type: 'string' },
  key: { type: 'string' },
  epic: { type: 'string' },
  story: { type: 'string' },
  'keep-manifest': { type: 'boolean', default: false },
  'cache-dir': { type: 'string' },
  'setup-project': { type: 'boolean', default: false },
  json: { type: 'boolean', default: false },
  yes: { type: 'boolean', default: false },
  'dry-run': { type: 'boolean', default: false },
  eod: { type: 'boolean', default: false },
  spent: { type: 'string' },
  tested: { type: 'boolean', default: false },
  reason: { type: 'string' },
  new: { type: 'string', multiple: true },
  sprint: { type: 'string' },
  help: { type: 'boolean', short: 'h', default: false },
} as const satisfies ParseArgsOptionsConfig;

/** Options that take a value (`--name value`), so the value is not read as the command. */
const VALUE_OPTIONS = Object.entries(OPTIONS).flatMap(([name, { type }]) => (type === 'string' ? [`--${name}`] : []));

/**
 * `argv` with `setup`'s value-less `--project` renamed to the flag `--setup-project` (`--project <slug>` everywhere
 * else); `--project` itself is not skipped as an option with a value, so `setup --project demo` leaves `demo` unexpected.
 */
function setupFlags(argv: string[]): string[] {
  if (argv.includes('--setup-project')) throw new UsageError("Unknown option '--setup-project'");
  const command = argv.find((arg, index) => !arg.startsWith('-') && !(index > 0 && VALUE_OPTIONS.includes(argv[index - 1]!) && argv[index - 1] !== '--project'));
  return command === 'setup' ? argv.map((arg) => (arg === '--project' ? '--setup-project' : arg)) : argv;
}

function parseOptions(argv: string[]): Options | 'help' {
  let parsed;
  try {
    parsed = parseArgs({ args: setupFlags(argv), allowPositionals: true, options: OPTIONS });
  } catch (error) {
    throw new UsageError(errorMessage(error));
  }
  const { values, positionals } = parsed;
  if (values.help) return 'help';
  const [command, ...extra] = positionals;
  if (!command) throw new UsageError('missing command');
  if (!COMMANDS.includes(command as Command)) throw new UsageError(`unknown command "${command}"`);
  let skillsAction: SkillsAction | undefined;
  if (command === 'skills') {
    const action = extra.shift();
    if (!SKILLS_ACTIONS.includes(action as SkillsAction)) throw new UsageError(`skills needs one of: ${SKILLS_ACTIONS.join(', ')}`);
    skillsAction = action as SkillsAction;
  }
  let sprintAction: SprintAction | undefined;
  let refs: number[] | undefined;
  if (command === 'sprint') {
    const action = extra.shift();
    if (!SPRINT_ACTIONS.includes(action as SprintAction)) throw new UsageError(`sprint needs one of: ${SPRINT_ACTIONS.join(', ')}`);
    sprintAction = action as SprintAction;
    if (sprintAction === 'list') {
      if (values.name !== undefined) throw new UsageError('--name applies only to sprint create and sprint add');
    } else {
      if (values.name === undefined || values.name.trim() === '') throw new UsageError(`sprint ${sprintAction} needs --name <name>, the sprint's name`);
    }
    if (sprintAction === 'add') {
      const args = extra.splice(0);
      if (args.length === 0) throw new UsageError('sprint add needs the refs of the user stories to add (e.g. 84 or #84)');
      refs = args.map((arg) => {
        const parsed = parseRef(arg);
        if (parsed === undefined) throw new UsageError(`sprint add needs user story refs (e.g. 84 or #84), got "${arg}"`);
        return parsed;
      });
    }
  } else if (values.name !== undefined) {
    throw new UsageError('--name applies only to sprint create and sprint add');
  }
  let ref: number | undefined;
  let text: string | undefined;
  let dueDate: string | undefined;
  if (command === 'show') {
    const refArg = extra.shift();
    ref = refArg === undefined ? undefined : parseRef(refArg);
    if (ref === undefined) throw new UsageError(`show needs the ref of a user story, task or issue (e.g. 84 or #84)${refArg === undefined ? '' : `, got "${refArg}"`}`);
  }
  if (command === 'status' || command === 'comment' || command === 'due') {
    // The rest of the words, so `status 84 In progress` needs no quotes (PowerShell 5.1 mangles them); for due, the
    // words after the day are the comment, unquoted.
    const [refArg, ...words] = extra.splice(0);
    const what = { status: '<status>', comment: '<text>', due: '<YYYY-MM-DD>' }[command];
    const whose = command === 'due' ? "the ticket's ref" : 'the ref of your ticket or task';
    ref = refArg === undefined ? undefined : parseRef(refArg);
    if (ref === undefined) throw new UsageError(`${command} needs ${whose} (e.g. 84 or #84), then ${what}${refArg === undefined ? '' : `, got "${refArg}"`}`);
    if (command === 'due') {
      const dayArg = words.shift();
      if (dayArg === undefined || !parseDay(dayArg)) throw new UsageError(`due needs the new due date as YYYY-MM-DD after the ref${dayArg === undefined ? '' : `, got "${dayArg}"`}`);
      dueDate = dayArg;
    }
    const rest = words.join(' ').trim();
    if (rest === '' && command !== 'due') throw new UsageError(`${command} needs ${what} after the ref`);
    text = rest === '' ? undefined : rest;
  }
  let review: ReviewAction | undefined;
  if (command === 'review') {
    const action = extra.shift() as ReviewActionName;
    if (!REVIEW_ACTIONS.includes(action)) throw new UsageError(`review needs one of: ${REVIEW_ACTIONS.join(', ')}`);
    // The words after the key (and the comment id), as for `comment`; text with dashes goes after `--`.
    const [keyArg, ...rest] = extra.splice(0);
    if (keyArg === undefined || !KEY_PATTERN.test(keyArg)) {
      throw new UsageError(`review ${action} needs a backlog item key matching ${KEY_PATTERN} (e.g. AUTH-LOGIN)${keyArg === undefined ? '' : `, got "${keyArg}"`}`);
    }
    if (action === 'approve') {
      if (rest.length > 0) throw new UsageError(`unexpected argument "${rest[0]}": review approve takes no text; use review comment`);
      review = { action, key: keyArg };
    } else if (action === 'resolve') {
      const [id, ...words] = rest;
      const reply = words.join(' ').trim();
      if (id === undefined || reply === '') throw new UsageError('review resolve needs the comment id (e.g. c1), then -- <reply>');
      review = { action, key: keyArg, id, reply };
    } else {
      const words = rest.join(' ').trim();
      if (action === 'comment') {
        if (words === '') throw new UsageError('review comment needs -- <text> after the key');
        review = { action, key: keyArg, text: words };
      } else {
        review = { action, key: keyArg, ...(words !== '' && { text: words }) };
      }
    }
  }
  let key: string | undefined;
  let parent: AdoptParent | undefined;
  if (command === 'adopt') {
    ref = values.ref === undefined ? undefined : parseRef(values.ref);
    if (ref === undefined) throw new UsageError(`adopt needs --ref <n>, the Taiga ref of the hand-made item (e.g. 84 or #84)${values.ref === undefined ? '' : `, got "${values.ref}"`}`);
    key = values.key;
    if (key === undefined || !KEY_PATTERN.test(key)) {
      throw new UsageError(`adopt needs --key <KEY> for the new backlog item, matching ${KEY_PATTERN} (e.g. AUTH-LOGIN)${key === undefined ? '' : `, got "${key}"`}`);
    }
    if (values.epic !== undefined && values.story !== undefined) throw new UsageError('adopt takes one parent: --epic for a user story, --story for a task');
    if (values.epic !== undefined) parent = { type: 'epic', key: values.epic };
    if (values.story !== undefined) parent = { type: 'story', key: values.story };
    if (parent && !KEY_PATTERN.test(parent.key)) throw new UsageError(`--${parent.type} must be a backlog item key matching ${KEY_PATTERN}, got "${parent.key}"`);
  } else if (command === 'pull') {
    key = values.key;
    if (key !== undefined && !KEY_PATTERN.test(key)) throw new UsageError(`pull --key needs a backlog item key matching ${KEY_PATTERN}, got "${key}"`);
    if (values.ref !== undefined) throw new UsageError('--ref applies only to adopt');
    if (values.epic !== undefined || values.story !== undefined) throw new UsageError('--epic and --story apply only to adopt');
  } else if (values.ref !== undefined || values.key !== undefined || values.epic !== undefined || values.story !== undefined) {
    throw new UsageError('--ref, --epic and --story apply only to adopt, --key to adopt and pull');
  }
  if (values['keep-manifest'] && command !== 'pull') throw new UsageError('--keep-manifest applies only to pull');
  let notifyKind: NotifyKind | undefined;
  if (command === 'notify') {
    const kind = extra.shift();
    if (!NOTIFY_KINDS.includes(kind as NotifyKind)) throw new UsageError(`notify needs one of: ${NOTIFY_KINDS.join(', ')}`);
    notifyKind = kind as NotifyKind;
  }
  let setupScope: SetupScope | undefined;
  if (command === 'setup') {
    if (values.project !== undefined) throw new UsageError('setup --project takes no value: it installs into the repository at the working directory');
    setupScope = values['setup-project'] ? 'project' : 'user';
  }
  if (extra.length > 0) throw new UsageError(`unexpected argument "${extra[0]}"`);
  if (values.project === undefined) {
    if (!PROJECTLESS.includes(command as Command)) throw new UsageError('--project <slug> is required');
  } else if (!PROJECT_SLUG_PATTERN.test(values.project)) {
    throw new UsageError(`invalid project slug "${values.project}"`);
  }
  if (values.application !== undefined && command !== 'login') throw new UsageError('--application applies only to login');
  if (values.application === '') throw new UsageError('--application needs the Application id');
  if (values.out !== undefined && command !== 'preview') throw new UsageError('--out applies only to preview');
  if (values.out === '') throw new UsageError('--out needs a file path');
  if (values['cache-dir'] !== undefined && command !== 'metrics') throw new UsageError('--cache-dir applies only to metrics');
  if (values['cache-dir'] === '') throw new UsageError('--cache-dir needs a directory');
  if (values.eod && command !== 'tickets') throw new UsageError('--eod applies only to tickets');
  if ((values.spent !== undefined || values.tested || values.reason !== undefined) && command !== 'status') throw new UsageError('--spent, --tested and --reason apply only to status');
  const reason = values.reason?.trim();
  if (reason === '') throw new UsageError('--reason needs the reason the ticket is late');
  let spent: number | undefined;
  if (values.spent !== undefined) {
    spent = /^\d+(\.\d+)?$/.test(values.spent) ? Number(values.spent) : Number.NaN;
    if (!(spent > 0)) throw new UsageError(`--spent needs the hours you spent, a number above 0 (e.g. 3 or 1.5), got "${values.spent}"`);
  }
  let newWork: NewWorkRequest[] | undefined;
  if (values.new !== undefined) {
    if (command !== 'tickets') throw new UsageError('--new applies only to tickets');
    newWork = values.new.map((value) => {
      const parsed = parseNewWork(value);
      if (!parsed) throw new UsageError(`--new needs <KEY>=<hours>[@<YYYY-MM-DD>] with hours above 0 (e.g. AUTH-LOGIN=5@2026-12-08), got "${value}"`);
      return parsed;
    });
    const keys = newWork.map((item) => item.key);
    const twice = keys.find((key, index) => keys.indexOf(key) !== index);
    if (twice !== undefined) throw new UsageError(`--new names ${twice} twice`);
  }
  if (values['project-name'] !== undefined) {
    if (command !== 'tickets') throw new UsageError('--project-name applies only to tickets');
    if (values.project !== undefined) throw new UsageError('tickets takes --project or --project-name, not both');
    if (values['project-name'].trim() === '') throw new UsageError('--project-name needs a text');
  }
  let sprint: string | undefined;
  if (values.sprint !== undefined) {
    if (command !== 'tickets') throw new UsageError('--sprint applies only to tickets');
    sprint = values.sprint.trim();
    if (sprint === '') throw new UsageError(`--sprint needs ${CURRENT_SPRINT} or a sprint name`);
    if (sprint !== CURRENT_SPRINT && values.project === undefined) throw new UsageError(`tickets --sprint <name> needs --project; --sprint ${CURRENT_SPRINT} works in every project`);
    if (values.project !== undefined && (values.from !== undefined || values.to !== undefined)) {
      throw new UsageError("tickets --project --sprint reports the sprint's days: leave out --from and --to");
    }
  }
  const sprintDays = sprint !== undefined && values.project !== undefined;
  if ((command === 'tickets' && !sprintDays) || (command === 'sprint' && sprintAction === 'create')) {
    for (const name of ['from', 'to'] as const) {
      const value = values[name];
      if (value === undefined) throw new UsageError(`${command} needs --${name} <YYYY-MM-DD>`);
      if (!parseDay(value)) throw new UsageError(`--${name} must be a calendar day as YYYY-MM-DD, got "${value}"`);
    }
    if (parseDay(values.from!)! > parseDay(values.to!)!) throw new UsageError(`--from ${values.from} is after --to ${values.to}`);
  } else if (!sprintDays && (values.from !== undefined || values.to !== undefined)) {
    throw new UsageError('--from and --to apply only to tickets and sprint create');
  }
  return {
    command: command as Command,
    project: values.project,
    projectName: values['project-name']?.trim(),
    from: values.from,
    to: values.to,
    sprint,
    skillsAction,
    sprintAction,
    name: values.name?.trim(),
    refs,
    ref,
    text,
    dueDate,
    key,
    parent,
    keepManifest: values['keep-manifest'],
    notifyKind,
    application: values.application,
    out: values.out,
    cacheDir: values['cache-dir'],
    review,
    setupScope,
    json: values.json,
    yes: values.yes,
    dryRun: values['dry-run'],
    eod: values.eod,
    newWork,
    spent,
    tested: values.tested,
    reason,
  };
}

function requireEnv(env: NodeJS.ProcessEnv, names: string[]): string[] {
  const missing = names.filter((name) => !env[name]);
  if (missing.length > 0) throw new UsageError(`missing environment variable(s): ${missing.join(', ')}`);
  return names.map((name) => env[name]!);
}

/** `env` completed from `<cwd>/.env`, if there is one: a variable set (non-empty) in `env` wins over the file. */
function withDotEnv(env: NodeJS.ProcessEnv, cwd: string): NodeJS.ProcessEnv {
  let text: string;
  try {
    text = readFileSync(join(cwd, '.env'), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return env;
    throw new UsageError(`cannot read .env: ${errorMessage(error)}`);
  }
  const merged = { ...env };
  for (const [name, value] of Object.entries(parseEnv(text))) {
    if (!merged[name]) merged[name] = value;
  }
  return merged;
}

/**
 * The secrets of the environment: TAIGA_PASSWORD, TAIGA_TOKEN and the password of a `user:password@` in TAIGA_API_URL
 * (raw and decoded). The client adds the tokens it obtains.
 */
function environmentSecrets(env: NodeJS.ProcessEnv): Secrets {
  const secrets = new Secrets();
  secrets.add(env.TAIGA_PASSWORD);
  secrets.add(env.TAIGA_TOKEN);
  const url = env.TAIGA_API_URL && URL.canParse(env.TAIGA_API_URL) ? new URL(env.TAIGA_API_URL) : undefined;
  if (url?.password) {
    secrets.add(url.password);
    secrets.add(decodeURIComponent(url.password));
  }
  return secrets;
}

/** Where a run's Taiga credentials come from. */
type Auth =
  | { source: 'environment'; apiUrl: string; token?: string; credentials?: { username: string; password: string } }
  | { source: 'login'; apiUrl: string; session: StoredSession };

/**
 * TAIGA_TOKEN or TAIGA_USERNAME/TAIGA_PASSWORD when set (environment or .env; with both, the password is the
 * fallback when Taiga rejects the token), else the stored login of `taigent login`.
 */
async function resolveAuth({ env, secrets }: Run): Promise<Auth> {
  const token = env.TAIGA_TOKEN || undefined;
  const credentials = env.TAIGA_USERNAME && env.TAIGA_PASSWORD ? { username: env.TAIGA_USERNAME, password: env.TAIGA_PASSWORD } : undefined;
  if (token || credentials) {
    const [apiUrl] = requireEnv(env, ['TAIGA_API_URL']);
    const url = URL.canParse(apiUrl!) ? new URL(apiUrl!) : undefined;
    if (url?.username || url?.password) {
      throw new UsageError('TAIGA_API_URL must not contain credentials (user:password@); set TAIGA_USERNAME and TAIGA_PASSWORD (or TAIGA_TOKEN) instead');
    }
    return { source: 'environment', apiUrl: apiUrl!, token, credentials };
  }
  const session = await StoredSession.open(env, secrets);
  if (!session) throw new LoginError(`not logged in to Taiga: ${LOGIN_HINT}, or set TAIGA_USERNAME and TAIGA_PASSWORD (or TAIGA_TOKEN)`);
  const wanted = env.TAIGA_API_URL;
  if (wanted && normalizeApiUrl(wanted) !== session.record.apiUrl) {
    throw new LoginError(`TAIGA_API_URL is ${wanted}, but the stored login is for ${session.record.apiUrl}: ${LOGIN_HINT} to log in to ${wanted}, or unset TAIGA_API_URL`);
  }
  return { source: 'login', apiUrl: session.record.apiUrl, session };
}

async function connectTaiga(run: Run, auth?: Auth): Promise<TaigaClient> {
  const resolved = auth ?? (await resolveAuth(run));
  const common = { apiUrl: resolved.apiUrl, retryUnitMs: retryUnitMs(run.env), secrets: run.secrets };
  if (resolved.source === 'login') return TaigaClient.connect({ ...common, authorizer: resolved.session });
  return TaigaClient.connect({ ...common, token: resolved.token, credentials: resolved.credentials });
}

/** TAIGENT_NOW: the instant `tickets` and `notify` take as now (ISO 8601 with a time and an offset), else the system clock. */
function clockNow(env: NodeJS.ProcessEnv): Date {
  const raw = env.TAIGENT_NOW;
  if (raw === undefined || raw === '') return new Date();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(raw) || Number.isNaN(Date.parse(raw))) {
    throw new UsageError(`TAIGENT_NOW must be an ISO 8601 instant with an offset (e.g. 2026-11-19T10:00:00+07:00), got "${raw}"`);
  }
  return new Date(raw);
}

/** TAIGENT_RETRY_UNIT_MS: milliseconds per second of 429 backoff (default 1000). */
function retryUnitMs(env: NodeJS.ProcessEnv): number | undefined {
  const raw = env.TAIGENT_RETRY_UNIT_MS;
  if (raw === undefined || raw === '') return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new UsageError(`TAIGENT_RETRY_UNIT_MS must be a non-negative integer (milliseconds), got "${raw}"`);
  }
  return value;
}

const MARKER: Record<Action, string> = { create: '  + ', update: '  ~ ', adopt: '  ~ ', link: '  + ', skip: '    skip ' };

/** Text form of a plan: a title, one line per operation, `extra` lines (e.g. orphans), then the counts. */
function formatPlanText<A extends Action, O extends { action: A }>(
  title: string,
  plan: PlanSummary<A> & { operations: O[] },
  describe: (op: O) => string,
  texts: { empty: string; matches: string; extra?: string[]; blocked?: number },
): string {
  const lines = [title, ...plan.operations.map((op) => `${MARKER[op.action]}${describe(op)}`)];
  if (plan.operations.length === 0) lines.push(`  (${texts.empty})`);
  lines.push(...(texts.extra ?? []));
  const counts = Object.entries<number>(plan.summary).map(([action, n]) => `${n} ${action === 'skip' ? 'unchanged' : `to ${action}`}`);
  if (texts.blocked) counts.push(`${texts.blocked} blocked`);
  lines.push(plan.changes || texts.blocked ? `${counts.join(', ')}.` : `No changes. Taiga matches ${texts.matches}.`);
  return `${lines.join('\n')}\n`;
}

/** Text form of a report: a title, one line per operation that wrote something, then the counts. */
function formatReportText<O extends { result: Result }>(
  title: string,
  report: { operations: O[]; summary: Partial<Record<Result, number>> },
  describe: (op: O) => string,
): string {
  const lines = [title, ...report.operations.filter((op) => op.result !== 'unchanged').map((op) => `  ${op.result} ${describe(op)}`)];
  lines.push(`${Object.entries(report.summary).map(([result, n]) => `${n} ${result}`).join(', ')}.`);
  return `${lines.join('\n')}\n`;
}

/**
 * The parts of a backlog plan that are reported but never acted on: blocked items (with each version of the fields
 * at stake), orphans, stale epic links and hand-made children.
 */
function formatLeftovers(plan: Plan): string[] {
  const lines: string[] = [];
  if (plan.blocked.length > 0) {
    lines.push('Blocked (changed on Taiga since taigent last wrote it, or never recorded; apply refuses until each is settled in backlog.yaml):');
    for (const item of plan.blocked) {
      lines.push(`  ! ${BLOCKED_LABEL[item.kind]} ${item.type} ${item.key}  (#${item.ref}, id ${item.id}): ${Object.keys(item.fields).join(', ')}`);
      for (const [field, versions] of Object.entries(item.fields)) {
        const baseline = 'baseline' in versions ? `baseline ${JSON.stringify(versions.baseline)}, ` : '';
        lines.push(`      ${field}: ${baseline}Taiga ${JSON.stringify(versions.taiga)}, manifest ${JSON.stringify(versions.manifest)}`);
      }
    }
  }
  if (plan.orphans.length > 0) {
    lines.push('Orphans (tagged src: on Taiga but not in the manifest; never deleted):');
    lines.push(...plan.orphans.map((orphan) => `  ! orphan ${orphan.type} ${orphan.key}  (#${orphan.ref}, id ${orphan.id})  "${orphan.subject}"`));
  }
  if (plan.staleLinks.length > 0) {
    lines.push('Stale links (story linked on Taiga to an epic it no longer belongs to in the manifest):');
    lines.push(
      ...plan.staleLinks.map(
        (link) =>
          `  ! stale link story ${link.key}  (#${link.ref}, id ${link.id}) -> epic ${link.epic}  (#${link.epicRef}, id ${link.epicId}): never removed; unlink it on Taiga if obsolete`,
      ),
    );
  }
  if (plan.handMadeChildren.length > 0) {
    lines.push('Hand-made children (on Taiga under a backlog item, not in the manifest; left untouched):');
    lines.push(
      ...plan.handMadeChildren.map(
        (child) => `  - hand-made ${child.type} #${child.ref} (id ${child.id})  "${child.subject}"  in ${child.type === 'task' ? 'story' : 'epic'} ${child.parent}`,
      ),
    );
  }
  return lines;
}

/** Prints `value` as JSON with --json, else `text()`. */
function emit(run: Run, value: unknown, text: () => string): void {
  print(run, run.options.json ? `${JSON.stringify(value, null, 2)}\n` : text());
}

/**
 * The review gate of plan/apply, bootstrap and upload. Unless the run may write (`--yes` without `--dry-run`; never
 * for `plan`), it prints the plan and returns the exit code: 0 without changes, 3 for `plan` and `--dry-run`, and a
 * usage error (2) for a writing command without `--yes`. Returns undefined when the run goes on to write.
 */
function reviewGate(run: Run, plan: { changes: boolean }, text: () => string): number | undefined {
  const { options } = run;
  const review = options.command === 'plan' || options.dryRun;
  if (options.yes && !review) return undefined;
  emit(run, plan, text);
  if (!plan.changes) return ExitCode.Ok;
  if (review) return ExitCode.Changes;
  throw new UsageError(`refusing to ${commandName(options)} without --yes; review the operations above, then re-run with --yes`);
}

/**
 * Validates one project's manifests, or every project under the manifests root, and their review.yaml (its keys only
 * for their format: an entry for an item the backlog no longer declares is ignored). Offline: no env needed.
 */
async function runValidate(run: Run): Promise<number> {
  const { options, env, cwd } = run;
  const root = manifestsRoot(env, cwd);
  const slugs = options.project ? [options.project] : await listProjectSlugs(root);
  if (slugs.length === 0) {
    throw new ManifestError([{ file: root, path: '', rule: 'file-exists', message: 'no project manifest directory found' }]);
  }
  const projects: LoadedProject[] = [];
  const issues: ManifestIssue[] = [];
  for (const slug of slugs) {
    const { dir } = projectLayout(slug, env, cwd);
    let project: LoadedProject | undefined;
    try {
      project = await loadManifests(dir, slug);
      projects.push(project);
    } catch (error) {
      if (!(error instanceof ManifestError)) throw error;
      issues.push(...error.issues);
    }
    const reviewPath = join(dir, REVIEW_FILE);
    if (!existsSync(reviewPath)) continue;
    try {
      await loadReview(reviewPath);
      project?.files.push(reviewPath);
    } catch (error) {
      if (!(error instanceof ManifestError)) throw error;
      issues.push(...error.issues);
    }
  }
  if (issues.length > 0) throw new ManifestError(issues);

  const report = projects.map(({ slug, files }) => ({ slug, files: files.map((file) => relative(cwd, file)) }));
  print(
    run,
    options.json
      ? `${JSON.stringify({ valid: true, projects: report }, null, 2)}\n`
      : `${report.flatMap(({ files }) => files.map((file) => `${file}: ok`)).join('\n')}\nAll manifests follow the conventions.\n`,
  );
  return ExitCode.Ok;
}

/** `preview`: the backlog as apply would write it, with its review, as Markdown (or JSON). Offline: no env needed. */
async function runPreview(run: Run): Promise<number> {
  const { options, env, cwd } = run;
  const slug = options.project!;
  const preview = await buildPreview(projectLayout(slug, env, cwd).dir, slug);
  const output = options.json ? `${JSON.stringify(preview, null, 2)}\n` : renderPreviewMarkdown(preview);
  if (options.out === undefined) {
    print(run, output);
    return ExitCode.Ok;
  }
  const path = resolve(cwd, options.out);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, output);
  emit(run, { out: relative(cwd, path) }, () => `Preview written to ${relative(cwd, path)}\n`);
  return ExitCode.Ok;
}

/** `review`: record a verdict, a review comment or a resolved comment in review.yaml. Offline: no env needed. */
async function runReview(run: Run): Promise<number> {
  const { options, env, cwd } = run;
  const slug = options.project!;
  const result = await recordReview(projectLayout(slug, env, cwd).dir, slug, options.review!);
  emit(run, result, () => {
    const { verdict, comments } = result.review;
    const lines = [`${result.key}: ${verdict === undefined ? 'no verdict' : verdict === 'approved' ? 'approved' : 'changes requested'}`];
    if (result.comment) lines.push(`  comment ${result.comment.id}: ${result.comment.resolved ? `resolved, reply: ${result.comment.reply}` : result.comment.text}`);
    lines.push(`  ${comments.filter((comment) => !comment.resolved).length} open comment(s). Written to ${REVIEW_FILE}; run taigent validate --project ${slug}.`);
    return `${lines.join('\n')}\n`;
  });
  return ExitCode.Ok;
}

/** `trace`: the requirements traceability matrix, coverage gaps and quality findings of requirements.yaml. Offline. */
async function runTrace(run: Run): Promise<number> {
  const { options, env, cwd } = run;
  const slug = options.project!;
  const layout = projectLayout(slug, env, cwd);
  const { manifests } = await loadManifests(layout.dir, slug, { require: ['requirements'] });
  const { items } = await readState(layout.state, { id: 0, slug });
  const refs = Object.fromEntries(Object.entries(items).map(([key, entry]) => [key, entry.ref]));
  const report = buildTrace(slug, manifests.requirements!, manifests.backlog, refs);
  emit(run, report, () => formatTraceText(report));
  return ExitCode.Ok;
}

/** `bootstrap`: create the project declared in project.yaml, or fill what an existing one lacks. */
async function runBootstrap(run: Run): Promise<number> {
  const slug = run.options.project!;
  const layout = projectLayout(slug, run.env, run.cwd);
  const manifest = (await loadManifests(layout.dir, slug, { require: ['project'] })).manifests.project!;
  const client = await connectTaiga(run);

  const remote = await readBootstrapRemote(manifest, client, layout.state);
  const plan = planBootstrap(manifest, remote);

  const gate = reviewGate(run, plan, () =>
    formatPlanText(`Bootstrap plan for project ${plan.project.slug} (${plan.project.exists ? `id ${plan.project.id}` : 'new'}):`, plan, describeBootstrapOperation, {
      empty: 'project.yaml declares nothing',
      matches: 'the manifest',
    }),
  );
  if (gate !== undefined) return gate;

  const report = await executeBootstrap(plan, remote.project, client, layout.state);
  emit(run, report, () => formatReportText(`Bootstrapped project ${report.project.slug} (id ${report.project.id}):`, report, describeBootstrapOperation));
  return ExitCode.Ok;
}

/** `upload`: upsert docs.yaml's wiki pages by slug and add its attachments that Taiga lacks. */
async function runUpload(run: Run): Promise<number> {
  const slug = run.options.project!;
  const { manifests } = await loadManifests(projectLayout(slug, run.env, run.cwd).dir, slug, { require: ['docs'] });
  const client = await connectTaiga(run);
  const remote = await readUploadRemote(manifests.docs!, manifests.backlog, client, slug);
  const plan = planUpload(manifests.docs!, remote, run.cwd);

  const gate = reviewGate(run, plan, () =>
    formatPlanText(`Upload plan for project ${plan.project.slug} (id ${plan.project.id}):`, plan, describeUploadOperation, {
      empty: 'docs.yaml declares nothing',
      matches: 'docs.yaml',
    }),
  );
  if (gate !== undefined) return gate;

  const report = await executeUpload(plan, client, run.cwd);
  emit(run, report, () =>
    formatReportText(`Uploaded to project ${report.project.slug} (id ${report.project.id}):`, report, (op) => `${describeUploadOperation(op)}  -> id ${op.id}`),
  );
  return ExitCode.Ok;
}

const clientLabel = (name: string) => USER_CLIENTS.find((client) => client.name === name)?.label ?? name;

/** `client` as one line of setup's text output. */
function formatSetupClient(client: SetupClient): string {
  const label = clientLabel(client.name);
  return client.status === 'configured' ? `${label}: skills in ${client.skills}, MCP server in ${client.mcp}` : `${label}: skipped (${client.reason})`;
}

/** Whether setup changes (or, in a dry run, would change) a file: `unchanged` and `kept` files are left as they are. */
const setupChanges = (report: SetupReport) => report.files.some(({ status }) => status !== 'unchanged' && status !== 'kept');

/** The text of setup's files: the clients (`taigent setup`), each changed or kept file, then the counts (`dryRun`: of what it would do). */
function formatSetupFiles(report: SetupReport, dryRun: boolean): string[] {
  const count = (status: SetupStatus) => report.files.filter((file) => file.status === status).length;
  const changes = setupChanges(report);
  const kept = count('kept');
  const counts = `${count('created')} created, ${count('updated')} updated, ${count('removed')} removed, ${count('unchanged')} unchanged${kept > 0 ? `, ${kept} kept` : ''}`;
  const lines = (report.clients ?? []).map(formatSetupClient);
  lines.push(...report.files.filter(({ status }) => status !== 'unchanged').map(({ path, status, reason }) => `${path}: ${status}${reason ? ` (${reason})` : ''}`));
  if (report.clients && report.files.length === 0) lines.push(`No client found (${USER_CLIENTS.map(({ label }) => label).join(', ')}): install one, then run taigent setup again.`);
  if (dryRun) lines.push(changes ? `Dry run, nothing written, no login or check. Files that would change: ${counts}.` : `Taigent is up to date (${counts}). Dry run: no login or check.`);
  else if (report.files.length > 0) lines.push(`Taigent installed: ${counts}.`);
  return lines;
}

/** Where setup found the Taiga credentials: TAIGA_* (as resolveAuth), the login of `taigent login`, or none. */
type LoginSource = 'stored' | 'environment' | 'missing';
/** One step of setup after the files: done (with its result), failed (exit 5 or 2), or not run and why. */
type SetupCheck<Result> = ({ status: 'ok' } & Result) | { status: 'failed'; error: string } | { status: 'skipped'; reason: string };
type SetupLogin = { source: LoginSource } & SetupCheck<{ apiUrl: string; user: { id: number; username: string } }>;
type SetupMcp = SetupCheck<{ projects: number }>;

const SETUP_LOGIN_HINT = 'run `taigent login` in your own terminal (it asks for your password there, never through an agent), then run taigent setup again';

async function loginSource(env: NodeJS.ProcessEnv): Promise<LoginSource> {
  if (env.TAIGA_TOKEN || (env.TAIGA_USERNAME && env.TAIGA_PASSWORD)) return 'environment';
  return (await hasStoredLogin(env)) ? 'stored' : 'missing';
}

/** A failed setup step: its message and exit code. Other errors are not a check result and propagate. */
function checkFailure(error: unknown): { error: string; code: ExitCode } {
  if (error instanceof TaigaAuthError) return { error: hintedAuthError(error).message, code: ExitCode.Taiga };
  if (error instanceof TaigaError || error instanceof McpCheckError) return { error: error.message, code: ExitCode.Taiga };
  if (error instanceof LoginError || error instanceof UsageError || error instanceof McpStartError) return { error: error.message, code: ExitCode.Usage };
  throw error;
}

/**
 * Setup's login step: without credentials, the `taigent login` flow in a terminal, else the hint to log in (not a
 * failure); then the check of the credentials, as `whoami`. `say` prints the text that goes before the prompts.
 */
async function setupLogin(run: Run, say: (lines: string[]) => void): Promise<{ login: SetupLogin; code: ExitCode }> {
  let source = await loginSource(run.env);
  if (source === 'missing') {
    if (!isTerminal()) return { login: { source, status: 'skipped', reason: `not logged in to Taiga: ${SETUP_LOGIN_HINT}` }, code: ExitCode.Ok };
    say(['Not logged in to Taiga: running taigent login.']);
    try {
      await interactiveLogin(run);
      source = 'stored';
    } catch (error) {
      if (error instanceof PromptCancelled) throw error;
      const failure = checkFailure(error);
      return { login: { source, status: 'failed', error: failure.error }, code: failure.code };
    }
  }
  try {
    const { auth, me } = await whoami(run);
    return { login: { source, status: 'ok', apiUrl: auth.apiUrl, user: { id: me.id, username: me.username } }, code: ExitCode.Ok };
  } catch (error) {
    const failure = checkFailure(error);
    return { login: { source, status: 'failed', error: failure.error }, code: failure.code };
  }
}

/**
 * Setup's MCP check, after a login check that passed: starts the `taiga` server entry setup wrote, as a client would
 * (`mcpCheckTarget`), and calls `listProjects`. A command that cannot start fails with its fix (exit 2: nothing reached
 * Taiga); a project whose `node_modules/taigent` is not installed yet is not checked.
 */
async function setupMcpCheck(run: Run, login: SetupLogin): Promise<{ mcp: SetupMcp; code: ExitCode }> {
  if (login.status !== 'ok') return { mcp: { status: 'skipped', reason: login.status === 'failed' ? 'the login check failed' : 'no login' }, code: ExitCode.Ok };
  const target = await mcpCheckTarget(run.options.setupScope ?? 'user', run.cwd);
  if ('skipped' in target) return { mcp: { status: 'skipped', reason: target.skipped }, code: ExitCode.Ok };
  try {
    return { mcp: { status: 'ok', ...(await checkMcp({ ...target.launch, cwd: target.cwd, env: run.env })) }, code: ExitCode.Ok };
  } catch (error) {
    const failure = checkFailure(error instanceof McpStartError ? new McpStartError(`${error.message}; ${target.fix}`) : error);
    return { mcp: { status: 'failed', error: failure.error }, code: failure.code };
  }
}

function formatSetupLogin(login: SetupLogin): string {
  if (login.status === 'ok') {
    const from = login.source === 'stored' ? 'the stored login' : 'the TAIGA_* variables';
    return `Login: ${login.user.username} (id ${login.user.id}) on ${login.apiUrl}, from ${from}.`;
  }
  if (login.status === 'failed') return `Login check failed: ${login.error}`;
  return `Login: ${login.reason}.`;
}

function formatSetupMcp(mcp: SetupMcp): string {
  if (mcp.status === 'ok') return `MCP server: ok (taigent mcp answered listProjects with ${mcp.projects} project(s)).`;
  if (mcp.status === 'failed') return `MCP check failed: ${mcp.error}`;
  return `MCP server: not checked (${mcp.reason}).`;
}

/** The lines of what setup found installed: one per skills directory with skills older than taigent, then the duplicates grouped per client, kind and place. */
function formatInstallCheck({ taigentVersion, outdatedSkills, duplicates }: InstallCheck): string[] {
  const lines: string[] = [];
  for (const [dir, skills] of Map.groupBy(outdatedSkills, ({ path }) => path.slice(0, path.lastIndexOf('/')))) {
    const fix = skills[0]!.scope === 'user' ? 'run taigent setup' : 'run taigent setup --project here';
    const list = skills.map(({ path, version }) => `${path.slice(dir.length + 1)} (${version ?? 'no version'})`).join(', ');
    lines.push(`Older than taigent ${taigentVersion} in ${dir}: ${list}; ${fix} to update them.`);
  }
  if (duplicates.length === 0) return lines;
  lines.push('Installed both for you and in this project (nothing was removed; taiga-setup says how to keep one):');
  const place = (path: string, kind: string) => (kind === 'skill' ? path.slice(0, path.lastIndexOf('/')) : path);
  const groups = Map.groupBy(duplicates, (d) => [d.client, d.kind, place(d.user, d.kind), place(d.project, d.kind), d.winner, d.rule].join('\0'));
  const outcome = { user: 'the user copy wins', project: 'the project copy wins', both: 'both are used' };
  for (const group of groups.values()) {
    const { client, kind, user, project, winner, rule } = group[0]!;
    const what = kind === 'skill' ? `skills ${group.map(({ name }) => name).join(', ')}` : 'MCP server taiga';
    lines.push(`  ${clientLabel(client)}: ${what} in ${place(user, kind)} and ${place(project, kind)}: ${outcome[winner]} (${rule}).`);
  }
  return lines;
}

/**
 * `setup`: install Taigent from the running taigent into the user config of each client found in the home directory
 * (`os.homedir()`: HOME, or USERPROFILE on Windows), or with `--project` into the repository at the working directory.
 * Then, unless it is a dry run (exit 3 with changes): the login step (`setupLogin`) and the MCP check
 * (`setupMcpCheck`); a check that fails exits 5 (Taiga or MCP) or 2 (credential store, variables, a server command
 * that cannot start). Last (in a dry run too), `checkInstall` for both scopes: skills older than this taigent, and
 * duplicates.
 */
async function runSetup(run: Run): Promise<number> {
  const { options, cwd, env } = run;
  const user = options.setupScope === 'user';
  const report = user ? await setupUser(homedir(), { dryRun: options.dryRun }) : await setupProject(cwd, { dryRun: options.dryRun });
  const installed = await checkInstall(homedir(), cwd);
  const lines = formatSetupFiles(report, options.dryRun);

  if (options.dryRun) {
    const reason = 'dry run: no login and no check';
    const login = { source: await loginSource(env), status: 'skipped', reason };
    emit(run, { ...report, login, mcp: { status: 'skipped', reason }, ...installed }, () => `${[...lines, ...formatInstallCheck(installed)].join('\n')}\n`);
    return setupChanges(report) ? ExitCode.Changes : ExitCode.Ok;
  }
  // Text goes out step by step: the login flow prompts after the file report.
  const say = (text: string[]) => !options.json && print(run, `${text.join('\n')}\n`);
  say(lines);
  const { login, code: loginCode } = await setupLogin(run, say);
  say([formatSetupLogin(login)]);
  const { mcp, code: mcpCode } = await setupMcpCheck(run, login);
  say([formatSetupMcp(mcp), ...formatInstallCheck(installed)]);

  const code = loginCode === ExitCode.Ok ? mcpCode : loginCode;
  const logIn = login.status === 'skipped' ? ['taigent login in your own terminal', 'taigent setup again'] : [];
  const next = [...(user ? [] : ['npm install']), ...logIn, 'restart your agents: they load skills and MCP servers when they start'];
  if (code === ExitCode.Ok) say([`Next: ${next.join(', then ')}.`]);
  // The vendored engineering skills read the repository's issue tracker and domain docs from what this skill writes.
  if (report.vendoredSkills?.length) say(['Engineering skills: once in this repository, after restarting your agent, run /setup-matt-pocock-skills (Codex: $setup-matt-pocock-skills) to choose its issue tracker and domain docs.']);
  if (options.json) print(run, `${JSON.stringify({ ...report, login, mcp, ...installed }, null, 2)}\n`);
  if (login.status === 'failed') printError(run.secrets, `taigent: setup: the login check failed: ${login.error}\n`);
  if (mcp.status === 'failed') printError(run.secrets, `taigent: setup: the MCP check failed: ${mcp.error}\n`);
  return code;
}

/** `skills sync|check`: keep the Claude copies of the Taigent skills identical to their source. Offline. */
async function runSkills(run: Run): Promise<number> {
  const { options, cwd } = run;
  try {
    if (options.skillsAction === 'sync') {
      const report = await syncSkills(cwd);
      const lines = [
        ...report.synced.map((skill) => `${SKILLS_TARGET}/${skill}: synced`),
        ...report.removed.map((skill) => `${SKILLS_TARGET}/${skill}: removed`),
      ];
      print(
        run,
        options.json
          ? `${JSON.stringify(report, null, 2)}\n`
          : `${[...lines, `${report.skills.length} Taigent skill(s) in sync.`].join('\n')}\n`,
      );
      return ExitCode.Ok;
    }
    const comparison = await compareSkills(cwd);
    if (options.json) {
      print(run, `${JSON.stringify(comparison, null, 2)}\n`);
    } else if (comparison.inSync) {
      print(run, `${comparison.skills.length} Taigent skill(s) in sync.\n`);
    } else {
      const lines = comparison.differences.map(({ skill, file, status }) => `${SKILLS_TARGET}/${skill}/${file}: ${status}`);
      print(run, `${lines.join('\n')}\nThe Claude copies differ from ${SKILLS_SOURCE}; run \`taigent skills sync\`.\n`);
    }
    return comparison.inSync ? ExitCode.Ok : ExitCode.Changes;
  } catch (error) {
    if (error instanceof SkillsSourceMissingError) throw new UsageError(error.message);
    throw error;
  }
}

/**
 * Reads backlog.yaml, Taiga and state.json and builds the plan, for `plan`/`apply` and `pull`. Errors only known once
 * Taiga is read become manifest issues of backlog.yaml.
 */
async function readPlan(run: Run): Promise<{ layout: ProjectLayout; backlog: Backlog; client: TaigaClient; remote: RemoteState; planned: PlannedBacklog }> {
  const slug = run.options.project!;
  const layout = projectLayout(slug, run.env, run.cwd);
  const backlog = (await loadManifests(layout.dir, slug, { require: ['backlog'] })).manifests.backlog!;
  const client = await connectTaiga(run);
  const remote = await readBacklogRemote(backlog, client, slug);
  const state = await readState(layout.state, remote.project);
  try {
    return { layout, backlog, client, remote, planned: buildPlan(backlog, remote, state) };
  } catch (error) {
    if (error instanceof RefMismatchError) {
      throw new ManifestError(error.mismatches.map(({ path, message }) => ({ file: layout.backlog, path, rule: 'item-ref', message })));
    }
    if (error instanceof LegacyStoryCreateError) throw legacyStoryCreatesError(layout.backlog, error.stories);
    if (error instanceof UnknownIssueValueError) throw unknownIssueValuesError(layout.backlog, error.values);
    if (error instanceof OnCreateValueError) throw unresolvedOnCreateError(layout.backlog, error.values);
    throw error;
  }
}

/**
 * `plan` and `apply`: compare backlog.yaml with Taiga and the baselines of state.json, then (apply --yes) run the
 * plan. Any blocked item makes them exit 6; `apply --yes` then refuses before writing anything.
 */
async function runPlan(run: Run): Promise<number> {
  const { options } = run;
  const { layout, client, remote, planned } = await readPlan(run);
  const { plan } = planned;
  const text = () =>
    formatPlanText(`Plan for project ${plan.project.slug} (id ${plan.project.id}):`, plan, describePlanOperation, {
      empty: 'manifest has no items',
      matches: 'the manifest',
      extra: formatLeftovers(plan),
      blocked: plan.blocked.length,
    });

  if (plan.blocked.length > 0) {
    if (options.command === 'apply' && options.yes && !options.dryRun) throw new BlockedPlanError(plan.blocked);
    emit(run, plan, text);
    return ExitCode.Blocked;
  }
  const gate = reviewGate(run, plan, text);
  if (gate !== undefined) return gate;

  const report = await executePlan(planned, client, layout.state, remote.customAttributes);
  emit(run, report, () => formatReportText(`Applied to project ${report.project.slug} (id ${report.project.id}):`, report, describeAppliedOperation));
  return ExitCode.Ok;
}

/**
 * `adopt`: writes the hand-made item `--ref` of the project into backlog.yaml as backlog item `--key`. Reads Taiga,
 * writes the manifest only; plan then proposes the `adopt` action. The project directory is validated first.
 */
async function runAdopt(run: Run): Promise<number> {
  const { options } = run;
  const slug = options.project!;
  const layout = projectLayout(slug, run.env, run.cwd);
  try {
    await loadManifests(layout.dir, slug);
  } catch (error) {
    // A project directory without any manifest yet is fine: adopt writes the first backlog.yaml.
    if (!(error instanceof ManifestError) || !error.issues.every((issue) => issue.rule === 'file-exists')) throw error;
  }
  const adopted = await adoptItem(layout.dir, slug, await connectTaiga(run), { ref: options.ref!, key: options.key!, ...(options.parent && { parent: options.parent }) });
  emit(
    run,
    adopted,
    () =>
      `Adopted ${adopted.type} #${adopted.ref} (id ${adopted.id}) as ${adopted.key} at ${adopted.path} of ${relative(run.cwd, layout.backlog)}.\n` +
      `Run taigent plan --project ${slug}: it proposes adopting it, and apply adds its src:${adopted.key.toLowerCase()} tag.\n`,
  );
  return ExitCode.Ok;
}

/**
 * `pull`: writes Taiga's values of `--key`, or of every blocked item, into backlog.yaml and sets their baseline in
 * state.json (`--keep-manifest`: the baseline only). Reads Taiga, writes local files only.
 */
async function runPull(run: Run): Promise<number> {
  const { options } = run;
  // backlog.yaml as read before Taiga: pull refuses to write over an edit made while it reads Taiga.
  const { digest } = await readBacklogFile(projectLayout(options.project!, run.env, run.cwd).dir);
  const { layout, backlog, planned } = await readPlan(run);
  const report = await pullItems(layout, backlog, planned, { key: options.key, keepManifest: options.keepManifest, baseDigest: digest });
  const { slug } = report.project;
  emit(run, report, () => {
    if (report.pulled.length === 0) return `Nothing to pull: no item of project ${slug} is blocked.\n`;
    const lines = report.pulled.map(
      (item) => `  ${item.type} ${item.key} #${item.ref}${item.kind ? ` (${BLOCKED_LABEL[item.kind]})` : ''}: ${item.fields.join(', ') || 'no difference'}`,
    );
    const into = report.keepManifest
      ? `backlog.yaml left as it is; the next apply writes its values. Baselines set to Taiga's values in ${relative(run.cwd, layout.state)}:`
      : `into ${relative(run.cwd, layout.backlog)}, baselines set in ${relative(run.cwd, layout.state)}:`;
    return `Pulled from project ${slug} (id ${report.project.id}) ${into}\n${lines.join('\n')}\nRun taigent plan --project ${slug} to check.\n`;
  });
  return ExitCode.Ok;
}

/** `tickets`: the user's Period's tickets by progress group, with their finishing day and due status, and the plan. Read-only. */
async function runTickets(run: Run): Promise<number> {
  const { options } = run;
  const now = clockNow(run.env);
  const client = await connectTaiga(run);
  const project = options.project === undefined ? undefined : await client.getProjectBySlug(options.project);
  const scope = project !== undefined ? { project } : options.projectName !== undefined ? { projectName: options.projectName } : {};
  const range = options.from === undefined ? null : dayRange(options.from, options.to!);
  const report = await readTickets(client, range, now, scope, { endOfDay: options.eod, sprint: options.sprint, newWork: options.newWork });
  emit(run, report, () => formatTicketsText(report));
  return ExitCode.Ok;
}

/** `projects`: the user's Taiga projects and their manifest directories, or one project's issue values. Read-only. */
async function runProjects(run: Run): Promise<number> {
  const { options, env, cwd } = run;
  const client = await connectTaiga(run);
  const root = manifestsRoot(env, cwd);
  if (options.project === undefined) {
    const report = await readProjects(client, root);
    emit(run, report, () => formatProjectsText(report, root, cwd));
  } else {
    const report = await readProjectDetail(client, options.project, root);
    emit(run, report, () => formatProjectDetailText(report, root, cwd));
  }
  return ExitCode.Ok;
}

/** `report`: the project's progress by sprint and by epic, and its stories in no sprint. Read-only. */
async function runReport(run: Run): Promise<number> {
  const report = await readProjectReport(await connectTaiga(run), run.options.project!);
  emit(run, report, () => formatProjectReportText(report));
  return ExitCode.Ok;
}

/** `snapshot`: the backlog on Taiga, written to snapshot.json. Read-only on Taiga. */
async function runSnapshot(run: Run): Promise<number> {
  const { options, env, cwd } = run;
  const snapshot = await readSnapshot(await connectTaiga(run), options.project!);
  const { snapshot: path } = projectLayout(options.project!, env, cwd);
  await writeSnapshot(path, snapshot);
  const summary = summarizeSnapshot(snapshot, relative(cwd, path));
  emit(run, summary, () => formatSnapshotText(options.project!, summary));
  return ExitCode.Ok;
}

/**
 * `metrics`: the dashboards' metrics of the project, from one read of Taiga (with each item's history, kept in
 * --cache-dir when given) and its manifests. Read-only on Taiga.
 */
async function runMetrics(run: Run): Promise<number> {
  const { options, env, cwd } = run;
  const slug = options.project!;
  const { dir } = projectLayout(slug, env, cwd);
  const releases = await readReleases(dir, slug);
  const cacheDir = options.cacheDir === undefined ? undefined : resolve(cwd, options.cacheDir);
  const snapshot = await readMetricsSnapshot(await connectTaiga(run), slug, cacheDir);
  const backlog = await readBacklogData(dir, slug);
  const report = computeMetrics(snapshot, { releases, backlog }, new Date());
  emit(run, report, () => formatMetricsText(report));
  return ExitCode.Ok;
}

/**
 * `sprint list|create|add`: list the sprints with their stories, or create a sprint / put stories
 * into one through the review gate (`--yes` writes, `--dry-run` only plans), like bootstrap and upload.
 */
async function runSprint(run: Run): Promise<number> {
  const { options } = run;
  const slug = options.project!;
  const client = await connectTaiga(run);
  if (options.sprintAction === 'list') {
    const list = await readSprints(client, slug);
    emit(run, list, () => formatSprintListText(list));
    return ExitCode.Ok;
  }
  if (options.sprintAction === 'create') {
    const plan = await planSprintCreate(client, slug, { name: options.name!, start: options.from!, finish: options.to! });
    const gate = reviewGate(run, plan, () =>
      formatPlanText(`Sprint plan for project ${plan.project.slug} (id ${plan.project.id}):`, plan, describeSprintCreateOperation, {
        empty: 'nothing to create',
        matches: 'the sprint',
      }),
    );
    if (gate !== undefined) return gate;
    const report = await executeSprintCreate(plan, client);
    emit(run, report, () => formatReportText(`Sprint of project ${report.project.slug} (id ${report.project.id}):`, report, describeSprintCreateOperation));
    return ExitCode.Ok;
  }
  const plan = await planSprintAdd(client, slug, options.name!, options.refs!);
  const title = `into sprint "${plan.sprint.name}" (id ${plan.sprint.id}) of project ${plan.project.slug}`;
  const gate = reviewGate(run, plan, () =>
    formatPlanText(`Plan: put user stories ${title}:`, plan, describeSprintAddOperation, { empty: 'no stories', matches: 'the request: every story is in the sprint' }),
  );
  if (gate !== undefined) return gate;
  const report = await executeSprintAdd(plan, client);
  emit(run, report, () => formatReportText(`Put user stories ${title}:`, report, describeSprintAddOperation));
  return ExitCode.Ok;
}

/** `show`: the full context of one user story, task or issue of the project, assigned to anyone. Read-only. */
async function runShow(run: Run): Promise<number> {
  const { options } = run;
  const context = await readTicketContext(await connectTaiga(run), options.project!, options.ref!);
  emit(run, context, () => formatTicketContextText(context));
  return ExitCode.Ok;
}

/** `status`: move one of the user's tickets or tasks to a status, at once (the request is the confirmation). */
async function runStatus(run: Run): Promise<number> {
  const { options } = run;
  // Before Taiga, so an invalid TAIGENT_NOW fails fast.
  const today = localDay(clockNow(run.env));
  const { spent, tested, reason } = options;
  const change = await setTicketStatus(await connectTaiga(run), options.project!, options.ref!, options.text!, { today, spent, tested, reason });
  const { ticket, spentTime } = change;
  const named = `#${ticket.ref} ${ticket.subject} (${ticket.project.slug})`;
  const spentText = spentTime === null ? '' : spentTime.changed ? `, Spent Time ${spentTime.from ?? 'none'} → ${spentTime.to}h` : `, Spent Time already ${spentTime.to}h`;
  const reasonText = change.reason === null ? '' : ', with the reason';
  emit(run, change, () => (change.changed ? `${named}: ${change.from} → ${change.to}${spentText}${reasonText}\n` : `${named} is already ${change.to}${spentText || ': nothing changed'}\n`));
  return ExitCode.Ok;
}

/** `comment`: add a comment to one of the user's tickets or tasks, at once. */
async function runComment(run: Run): Promise<number> {
  const { options } = run;
  const added = await commentTicket(await connectTaiga(run), options.project!, options.ref!, options.text!);
  emit(run, added, () => `Commented on #${added.ticket.ref} ${added.ticket.subject} (${added.ticket.project.slug})\n`);
  return ExitCode.Ok;
}

/** `due`: set the due date of one of the user's tickets, with an optional comment, at once. */
async function runDue(run: Run): Promise<number> {
  const { options } = run;
  const change = await setTicketDueDate(await connectTaiga(run), options.project!, options.ref!, options.dueDate!, options.text ?? null);
  const { ticket } = change;
  const named = `#${ticket.ref} ${ticket.subject} (${ticket.project.slug})`;
  emit(run, change, () => {
    const commented = change.comment === null ? '' : ', with a comment';
    if (change.changed) return `${named}: due date ${change.from ?? 'none'} → ${change.to}${commented}\n`;
    return change.comment === null ? `${named} is already due ${change.to}: nothing changed\n` : `${named} is already due ${change.to}: commented only\n`;
  });
  return ExitCode.Ok;
}

/** `notify`: build the week/day/eod message from the user's tickets and send it to their Telegram chat. */
async function runNotify(run: Run): Promise<number> {
  const { options } = run;
  const kind = options.notifyKind!;
  // Before Taiga, so a missing Telegram setup fails fast; the token joins the secrets no output may show.
  const target = options.dryRun ? undefined : resolveTelegram(run.env);
  run.secrets.add(target?.token);
  const now = clockNow(run.env);
  const client = await connectTaiga(run);
  const project = options.project === undefined ? undefined : await client.getProjectBySlug(options.project);
  const range = notifyRange(kind, now);
  // The messages show tickets only: no sprint work is read.
  const report = await readTickets(client, dayRange(range.from, range.to), now, project === undefined ? {} : { project }, { endOfDay: kind === 'eod', sprints: false });
  const text = notifyMessage(kind, report);
  if (target && text !== null) await sendTelegram(target, text);
  const sent = target !== undefined && text !== null;
  emit(run, { kind, range, text, sent, chatId: target?.chatId ?? null }, () => {
    if (text === null) return `Nothing to send: no unfinished planned ticket is due by ${report.today}\n`;
    return sent ? `Sent the ${kind} message to Telegram chat ${target!.chatId}\n` : `${text}\n`;
  });
  return ExitCode.Ok;
}

/** The URL typed at `taigent login`: http(s), no credentials; a bare host gets Taiga's `/api/v1`. */
function loginApiUrl(raw: string): string {
  if (!URL.canParse(raw)) throw new UsageError(`"${raw}" is not a URL (e.g. https://taiga.example.com/api/v1)`);
  const url = new URL(raw);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new UsageError(`the Taiga API URL must start with https:// or http://, got "${raw}"`);
  if (url.username || url.password) throw new UsageError('the Taiga API URL must not contain credentials (user:password@)');
  return normalizeApiUrl(`${url.origin}${url.pathname === '/' ? '/api/v1' : url.pathname}`);
}

/** `login`: refused without a terminal (stdin and stdout), else `interactiveLogin`. */
async function runLogin(run: Run): Promise<number> {
  if (!isTerminal()) {
    throw new LoginError('taigent login reads your password from a terminal: run `npx taigent login` in your own terminal window, not through an agent or a pipe');
  }
  await interactiveLogin(run);
  return ExitCode.Ok;
}

/**
 * The `taigent login` flow (also run by `setup` in a terminal): asks for the password in the user's terminal and
 * stores a token instead (src/login.ts). The URL and the username come from TAIGA_API_URL / TAIGA_USERNAME when set;
 * the password is never read from the environment.
 */
async function interactiveLogin(run: Run): Promise<void> {
  const { env, options, secrets } = run;
  if (env.TAIGA_API_URL) print(run, `Taiga API URL: ${env.TAIGA_API_URL} (from TAIGA_API_URL)\n`);
  const apiUrl = loginApiUrl(env.TAIGA_API_URL || (await ask('Taiga API URL (e.g. https://taiga.example.com/api/v1): ')));
  if (env.TAIGA_USERNAME) print(run, `Username: ${env.TAIGA_USERNAME} (from TAIGA_USERNAME)\n`);
  const username = env.TAIGA_USERNAME || (await ask('Username or email: '));
  if (!username) throw new UsageError('no username entered');
  const password = await askHidden('Password (not shown): ');
  if (!password) throw new UsageError('no password entered');
  secrets.add(password);

  let stored;
  try {
    stored = await storeLogin({ env, apiUrl, username, password, application: options.application, secrets });
  } catch (error) {
    if (error instanceof TaigaAuthError && error.credential === 'password') {
      throw new TaigaError(`Taiga at ${apiUrl} refused the username or password`, error.status);
    }
    throw error;
  }
  const what =
    stored.record.method === 'application-token'
      ? `an application token of Application ${stored.record.application}`
      : 'a refresh token (log in again when taigent has not been used for its lifetime, 8 days by default)';
  print(run, `Logged in to ${apiUrl} as ${username}.\nStored ${what} in ${stored.storeLabel}; your password was not stored.\n`);
}

/** Which Taiga user the credentials of this run act as, checked with `GET /users/me` (`whoami`, setup's login check). */
async function whoami(run: Run): Promise<{ auth: Auth; me: { id: number; username: string } }> {
  const auth = await resolveAuth(run);
  return { auth, me: await (await connectTaiga(run, auth)).getMe() };
}

/** `logout`: deletes the stored login; an application token is deleted on Taiga too. */
async function runLogout(run: Run): Promise<number> {
  const removed = await removeLogin(run.env, run.secrets);
  if (!removed) {
    print(run, 'Not logged in: there is no stored login to remove.\n');
    return ExitCode.Ok;
  }
  const { record, revoked } = removed;
  const onTaiga =
    record.method === 'application-token'
      ? ` Deleted ${revoked} application token(s) on Taiga.`
      : ' Taiga cannot revoke a refresh token: the deleted one would stop working after its lifetime (8 days by default).';
  print(run, `Removed the login to ${record.apiUrl} as ${record.username}.${onTaiga}\n`);
  return ExitCode.Ok;
}

/** `whoami`: which Taiga user the credentials of this run act as, and where the credentials come from. */
async function runWhoami(run: Run): Promise<number> {
  const { auth, me } = await whoami(run);
  const [credentials, described] =
    auth.source === 'login'
      ? [{ source: 'login', method: auth.session.record.method, store: auth.session.storeLabel }, `stored login (${auth.session.record.method}, in ${auth.session.storeLabel})`]
      : [{ source: 'environment', variables: auth.credentials ? 'TAIGA_USERNAME, TAIGA_PASSWORD' : 'TAIGA_TOKEN' }, `environment (${auth.credentials ? 'TAIGA_USERNAME, TAIGA_PASSWORD' : 'TAIGA_TOKEN'})`];
  emit(run, { apiUrl: auth.apiUrl, user: { id: me.id, username: me.username }, credentials }, () =>
    `Taiga: ${auth.apiUrl}\nUser: ${me.username} (id ${me.id})\nCredentials: ${described}\n`,
  );
  return ExitCode.Ok;
}

/**
 * `mcp`: the Taiga MCP server on stdin/stdout. With TAIGA_USERNAME/TAIGA_PASSWORD it logs in itself; with the stored
 * login or TAIGA_TOKEN it goes through the local proxy of src/mcp.ts and never sees a real credential.
 */
async function runMcp(run: Run): Promise<number> {
  const auth = await resolveAuth(run);
  if (auth.source === 'environment' && auth.credentials) {
    await serveMcp({ TAIGA_API_URL: auth.apiUrl, TAIGA_USERNAME: auth.credentials.username, TAIGA_PASSWORD: auth.credentials.password });
    return ExitCode.Ok;
  }
  const authorizer: TaigaAuthorizer =
    auth.source === 'login' ? auth.session : { credential: 'token', authorization: () => `Bearer ${auth.token!}`, renew: async () => false };
  const proxy = await startProxy({ apiUrl: auth.apiUrl, authorizer, secrets: run.secrets, log: (text) => printError(run.secrets, text) });
  try {
    const username = auth.source === 'login' ? auth.session.record.username : 'taigent';
    await serveMcp({ TAIGA_API_URL: proxy.url, TAIGA_USERNAME: username, TAIGA_PASSWORD: proxy.password });
  } finally {
    await proxy.close();
  }
  return ExitCode.Ok;
}

function dispatch(run: Run): Promise<number> {
  switch (run.options.command) {
    case 'setup':
      return runSetup(run);
    case 'validate':
      return runValidate(run);
    case 'preview':
      return runPreview(run);
    case 'review':
      return runReview(run);
    case 'trace':
      return runTrace(run);
    case 'bootstrap':
      return runBootstrap(run);
    case 'upload':
      return runUpload(run);
    case 'skills':
      return runSkills(run);
    case 'tickets':
      return runTickets(run);
    case 'projects':
      return runProjects(run);
    case 'report':
      return runReport(run);
    case 'snapshot':
      return runSnapshot(run);
    case 'metrics':
      return runMetrics(run);
    case 'sprint':
      return runSprint(run);
    case 'show':
      return runShow(run);
    case 'status':
      return runStatus(run);
    case 'comment':
      return runComment(run);
    case 'due':
      return runDue(run);
    case 'notify':
      return runNotify(run);
    case 'plan':
    case 'apply':
      return runPlan(run);
    case 'pull':
      return runPull(run);
    case 'adopt':
      return runAdopt(run);
    case 'login':
      return runLogin(run);
    case 'logout':
      return runLogout(run);
    case 'whoami':
      return runWhoami(run);
    case 'mcp':
      return runMcp(run);
  }
}

/** `error` naming what to fix: the variable or the stored login Taiga rejected. */
function hintedAuthError(error: TaigaAuthError): TaigaAuthError {
  const hint = { token: 'check TAIGA_TOKEN', password: 'check TAIGA_USERNAME and TAIGA_PASSWORD', login: LOGIN_HINT }[error.credential];
  return new TaigaAuthError(error.credential, `${error.message} (${hint})`, error.status);
}

function fail(secrets: Secrets, code: ExitCode, kind: string, error: Error, json: boolean, extra: Record<string, unknown> = {}): number {
  printError(secrets, `taigent: ${error.message}\n`);
  if (json) process.stdout.write(secrets.redact(`${JSON.stringify({ error: { kind, message: error.message, ...extra } }, null, 2)}\n`));
  return code;
}

/**
 * Runs the CLI and returns the process exit code. Variables missing from `processEnv` are read from `<cwd>/.env`.
 */
export async function main(argv: string[], processEnv: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): Promise<number> {
  const json = argv.includes('--json');
  let secrets = environmentSecrets(processEnv);
  try {
    const env = withDotEnv(processEnv, cwd);
    secrets = environmentSecrets(env);
    const options = parseOptions(argv);
    if (options === 'help') {
      process.stdout.write(`${USAGE}\n`);
      return ExitCode.Ok;
    }
    return await dispatch({ options, env, cwd, secrets });
  } catch (error) {
    if (error instanceof UsageError) {
      process.stderr.write(json ? '' : `${USAGE}\n\n`);
      return fail(secrets, ExitCode.Usage, 'usage', error, json);
    }
    if (error instanceof ManifestError) {
      // Report manifest files relative to the working directory, as the user wrote them.
      const relativeError = new ManifestError(error.issues.map((issue) => ({ ...issue, file: relative(cwd, issue.file) })));
      return fail(secrets, ExitCode.Validation, 'validation', relativeError, json, { issues: relativeError.issues });
    }
    if (error instanceof TaigaConflictError) {
      return fail(secrets, ExitCode.Taiga, 'conflict', error, json, { status: error.status ?? null, key: error.key ?? null });
    }
    if (error instanceof UploadTooLargeError) {
      return fail(secrets, ExitCode.Taiga, 'taiga', error, json, { status: error.status ?? null, file: error.file });
    }
    if (error instanceof BlockedPlanError) return fail(secrets, ExitCode.Blocked, 'blocked', error, json, { blocked: error.blocked });
    if (error instanceof PullError) {
      return fail(secrets, ExitCode.Validation, 'pull', error, json, { key: error.key, ...(error.description !== undefined && { description: error.description }) });
    }
    if (error instanceof LoginError) return fail(secrets, ExitCode.Usage, 'login', error, json);
    if (error instanceof PromptCancelled) return fail(secrets, ExitCode.Usage, 'usage', new UsageError('login cancelled'), json);
    if (error instanceof ProjectNotFoundError) return fail(secrets, ExitCode.Usage, 'project', error, json);
    if (error instanceof SprintNotFoundError) return fail(secrets, ExitCode.Usage, 'sprint', error, json);
    if (
      error instanceof TicketError ||
      error instanceof SprintError ||
      error instanceof NotifyConfigError ||
      error instanceof SetupError ||
      error instanceof HistoryCacheError ||
      error instanceof AdoptError ||
      error instanceof PullKeyError ||
      error instanceof ReviewError ||
      error instanceof ManifestChangedError
    ) {
      return fail(secrets, ExitCode.Usage, 'usage', error, json);
    }
    if (error instanceof TelegramError) return fail(secrets, ExitCode.Taiga, 'telegram', error, json);
    if (error instanceof TaigaAuthError) {
      return fail(secrets, ExitCode.Taiga, 'taiga', hintedAuthError(error), json, { status: error.status ?? null });
    }
    if (error instanceof TaigaError) return fail(secrets, ExitCode.Taiga, 'taiga', error, json, { status: error.status ?? null });
    printError(secrets, `taigent: internal error: ${error instanceof Error ? error.stack : String(error)}\n`);
    return ExitCode.Internal;
  }
}
