// `taigent show`: the full context of one user story, task or issue of a project, whoever it is assigned to, so that a
// developer's agent can work on it in a code repository: what it asks (description, custom attributes, tasks, parent
// story, epics), where it stands (status, assignees, due date, sprint) and what was said about it (comments,
// attachments). Read-only.

import { keyOf } from './managed.ts';
import { mapLimited, TAIGA_CONCURRENCY } from './taiga/concurrency.ts';
import type { TaigaClient, TaigaItemDetail } from './taiga/client.ts';
import { TicketError } from './ticket.ts';

/** What `show` shows: a user story, a task or an issue. */
export type ShownType = 'story' | 'task' | 'issue';

/** The `--json` output of `taigent show`: every field is null or empty when the item has none. */
export interface TicketContext {
  project: { id: number; slug: string; name: string };
  type: ShownType;
  id: number;
  ref: number;
  subject: string;
  /** The item's page on Taiga's web front (`<front>/project/<slug>/us|task|issue/<ref>`). */
  url: string;
  status: { name: string | null; isClosed: boolean };
  isBlocked: boolean;
  blockedNote: string | null;
  /** Usernames of the assignees (a story may have several). */
  assignees: string[];
  /** YYYY-MM-DD. */
  dueDate: string | null;
  sprint: { id: number; name: string; start: string; finish: string } | null;
  /** Tag names as Taiga stores them (lower case). */
  tags: string[];
  /** The backlog item key of its `src:<key>` tag, upper case as in the manifests. */
  key: string | null;
  /** Markdown, as Taiga holds it. */
  description: string;
  /** Attribute name → value, only the attributes with a value. */
  customAttributes: Record<string, unknown>;
  /** A story's points. */
  points: number | null;
  /** A story's epics. */
  epics: { ref: number; subject: string }[];
  /** A task's story. */
  story: { ref: number; subject: string; status: string | null } | null;
  /** A story's tasks, in Taiga's order. */
  tasks: { ref: number; subject: string; status: string; isClosed: boolean; assignee: string | null; description: string }[];
  /** An issue's type, severity and priority names. */
  issue: { type: string | null; severity: string | null; priority: string | null } | null;
  attachments: { name: string; url: string | null; size: number; description: string }[];
  /** Oldest first. */
  comments: { at: string; author: string | null; text: string }[];
}

/** Taiga's web path segment of each shown type. */
const WEB_PATH: Record<ShownType, string> = { story: 'us', task: 'task', issue: 'issue' };

/**
 * The context of the user story, task or issue `#ref` of project `slug`, assigned to anyone. A ref that is an epic,
 * or that no item of the project has, is a TicketError.
 */
export async function readTicketContext(client: TaigaClient, slug: string, ref: number): Promise<TicketContext> {
  const project = await client.getProjectBySlug(slug);
  const target = await client.resolveRef(slug, ref);
  if (target === undefined) throw new TicketError(`no user story, task or issue #${ref} in ${slug}: show takes the ref of a user story, task or issue`);
  if (target.type === 'epic') throw new TicketError(`#${ref} of ${slug} is an epic: show takes the ref of a user story, task or issue`);
  const type: ShownType = target.type;
  const item = await client.getItemDetail(type, target.id);
  const usernames = new Map(project.members.map((member) => [member.id, member.username]));
  const username = (id: number) => usernames.get(id) ?? `user ${id}`;

  const [values, comments, attachments, sprint, story, tasks, issue] = await Promise.all([
    project.customAttributes[type].length === 0 ? undefined : client.getAttributeValues(type, item.id),
    client.listComments(type, item.id),
    client.listAttachments(type, project.id, item.id),
    item.milestone === null ? null : client.listMilestones(project.id).then((sprints) => sprints.find((candidate) => candidate.id === item.milestone) ?? null),
    item.userStory === null ? null : client.getItem('story', item.userStory),
    type === 'story' ? readStoryTasks(client, item.id, username) : [],
    type === 'issue' ? readIssueValues(client, project.id, item) : null,
  ]);

  const customAttributes: Record<string, unknown> = {};
  for (const attribute of project.customAttributes[type]) {
    const value = values?.values[String(attribute.id)];
    // Only values with something in them: not unset, an empty string or an empty list.
    if (value !== null && value !== undefined && value !== '' && !(Array.isArray(value) && value.length === 0)) customAttributes[attribute.name] = value;
  }
  // Taiga serves its API under `<front>/api/v1`.
  const front = client.apiUrl.replace(/\/api\/v\d+\/*$/, '');
  const assignees = type === 'story' ? item.assignedUsers : item.assignedTo === null ? [] : [item.assignedTo];
  return {
    project: { id: project.id, slug: project.slug, name: project.name },
    type,
    id: item.id,
    ref: item.ref,
    subject: item.subject,
    url: `${front}/project/${project.slug}/${WEB_PATH[type]}/${item.ref}`,
    status: { name: item.status, isClosed: item.isClosed },
    isBlocked: item.isBlocked,
    blockedNote: item.blockedNote,
    assignees: assignees.map(username),
    dueDate: item.dueDate,
    sprint: sprint === null ? null : { id: sprint.id, name: sprint.name, start: sprint.start, finish: sprint.finish },
    tags: item.tags,
    key: keyOf(item) ?? null,
    description: item.description ?? '',
    customAttributes,
    points: type === 'story' ? item.totalPoints : null,
    epics: item.epics.map(({ ref: epicRef, subject }) => ({ ref: epicRef, subject })),
    story: story === null ? null : { ref: story.ref, subject: story.subject, status: story.status },
    tasks,
    issue,
    attachments: attachments.map(({ name, url, size, description }) => ({ name, url, size, description })),
    comments,
  };
}

/** The tasks of story `storyId`, each with its description (from its detail: the task list leaves it out). */
async function readStoryTasks(client: TaigaClient, storyId: number, username: (id: number) => string): Promise<TicketContext['tasks']> {
  const tasks = await client.listStoryTasks(storyId);
  const details = await mapLimited(tasks, TAIGA_CONCURRENCY, (task) => client.getItem('task', task.id));
  return tasks.map((task, index) => ({
    ref: task.ref,
    subject: task.subject,
    status: task.status,
    isClosed: task.isClosed,
    assignee: task.assignedTo === null ? null : username(task.assignedTo),
    description: details[index]!.description ?? '',
  }));
}

/** The names of an issue's type, severity and priority among the project's values; null when unset or unknown. */
async function readIssueValues(client: TaigaClient, projectId: number, issue: TaigaItemDetail): Promise<TicketContext['issue']> {
  const [types, severities, priorities] = await Promise.all([client.listIssueValues('type', projectId), client.listIssueValues('severity', projectId), client.listIssueValues('priority', projectId)]);
  const nameOf = (values: { id: number; name: string }[], id: number | null) => values.find((value) => value.id === id)?.name ?? null;
  return { type: nameOf(types, issue.type), severity: nameOf(severities, issue.severity), priority: nameOf(priorities, issue.priority) };
}

/** `text` with every line indented by `prefix`. */
function indent(text: string, prefix: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => (line === '' ? '' : `${prefix}${line}`))
    .join('\n');
}

/** The text output of `taigent show`: a header, the facts, then the description verbatim and the lists. */
export function formatTicketContextText(context: TicketContext): string {
  const typeName = { story: 'user story', task: 'task', issue: 'issue' }[context.type];
  const lines = [`#${context.ref} ${context.subject} (${typeName}, ${context.status.name ?? 'no status'})`, `URL: ${context.url}`];
  lines.push(`Project: ${context.project.name} (${context.project.slug})`);
  lines.push(`Key: ${context.key ?? 'none'}`);
  lines.push(`Assignees: ${context.assignees.length === 0 ? 'nobody' : context.assignees.join(', ')}`);
  lines.push(`Due: ${context.dueDate ?? 'none'}`);
  lines.push(`Sprint: ${context.sprint === null ? 'none' : `${context.sprint.name} (${context.sprint.start} – ${context.sprint.finish})`}`);
  if (context.isBlocked) lines.push(`Blocked: ${context.blockedNote ?? 'yes'}`);
  if (context.type === 'story') {
    lines.push(`Points: ${context.points ?? 'none'}`);
    lines.push(`Epics: ${context.epics.length === 0 ? 'none' : context.epics.map((epic) => `#${epic.ref} ${epic.subject}`).join(', ')}`);
  }
  if (context.type === 'task') lines.push(`Story: ${context.story === null ? 'none' : `#${context.story.ref} ${context.story.subject} (${context.story.status ?? 'no status'})`}`);
  if (context.issue !== null) lines.push(`Issue: type ${context.issue.type ?? 'none'}, severity ${context.issue.severity ?? 'none'}, priority ${context.issue.priority ?? 'none'}`);
  lines.push(`Tags: ${context.tags.length === 0 ? 'none' : context.tags.join(', ')}`);

  lines.push('', 'Description:', context.description === '' ? '(none)' : context.description);
  if (context.type === 'story') {
    lines.push('', 'Tasks:');
    if (context.tasks.length === 0) lines.push('  (none)');
    for (const task of context.tasks) {
      lines.push(`  #${task.ref} ${task.subject} (${task.status}, ${task.assignee ?? 'unassigned'})`);
      if (task.description !== '') lines.push(indent(task.description, '    '));
    }
  }
  const attributes = Object.entries(context.customAttributes);
  lines.push('', 'Custom attributes:', ...(attributes.length === 0 ? ['  (none)'] : attributes.map(([name, value]) => `  ${name}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)));
  lines.push('', 'Attachments:');
  if (context.attachments.length === 0) lines.push('  (none)');
  for (const attachment of context.attachments) {
    const description = attachment.description === '' ? '' : ` – ${attachment.description}`;
    lines.push(`  ${attachment.name} (${attachment.size} bytes): ${attachment.url ?? 'no URL'}${description}`);
  }
  lines.push('', 'Comments:');
  if (context.comments.length === 0) lines.push('  (none)');
  for (const comment of context.comments) {
    lines.push(`  ${comment.at} ${comment.author ?? 'unknown'}:`, indent(comment.text, '    '));
  }
  return `${lines.join('\n')}\n`;
}
