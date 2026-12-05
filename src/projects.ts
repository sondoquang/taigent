// The read-only `projects` command: the Taiga projects the user is a member of, whether the repository holds their
// manifests (`<manifests root>/<slug>/`), and for one project the issue values a backlog issue may name and the
// values an `on_create` may name (statuses, members, estimation roles and points, custom attributes).

import { stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { isFileNotFound } from './guards.ts';
import type { IssueValueField } from './items.ts';
import type { TaigaClient } from './taiga/client.ts';

/** One Taiga project as `projects` reports it. */
export interface ProjectEntry {
  id: number;
  slug: string;
  name: string;
  /** The user is an admin of the project (`i_am_admin`): bootstrap needs it. */
  admin: boolean;
  /** `<manifests root>/<slug>/` exists in the repository. */
  manifest: boolean;
}

export interface ProjectsReport {
  projects: ProjectEntry[];
}

/** A user story or task status of a project: what `taigent status` and `on_create` accept, and whether it closes the item. */
export interface StatusEntry {
  name: string;
  isClosed: boolean;
}

/**
 * `projects --project <slug>`: the project, the names of its issue values, its user story and task statuses, its
 * members' usernames, the roles a story's points count for, its points scale (without `?`) and the names of its user
 * story and task custom attributes, each in Taiga's order.
 */
export interface ProjectDetailReport {
  project: ProjectEntry;
  issueTypes: string[];
  severities: string[];
  priorities: string[];
  storyStatuses: StatusEntry[];
  taskStatuses: StatusEntry[];
  members: string[];
  pointsRoles: string[];
  points: { name: string; value: number }[];
  customAttributes: { story: string[]; task: string[] };
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch (error) {
    if (isFileNotFound(error)) return false;
    throw error;
  }
}

/** Every project the logged-in user is a member of, in Taiga's order; `manifestsRoot` is the absolute manifests root. */
export async function readProjects(client: TaigaClient, manifestsRoot: string): Promise<ProjectsReport> {
  const me = await client.getMe();
  const projects = await client.listMemberProjects(me.id);
  return {
    projects: await Promise.all(
      projects.map(async ({ id, slug, name, iAmAdmin }) => ({ id, slug, name, admin: iAmAdmin, manifest: await isDirectory(join(manifestsRoot, slug)) })),
    ),
  };
}

/** One visible project with what a backlog issue and an `on_create` may name; exit 5 (TaigaError) when it is not visible. */
export async function readProjectDetail(client: TaigaClient, slug: string, manifestsRoot: string): Promise<ProjectDetailReport> {
  const project = await client.getProjectBySlug(slug);
  const names = (field: IssueValueField) => client.listIssueValues(field, project.id).then((values) => values.map((value) => value.name));
  const [issueTypes, severities, priorities] = await Promise.all([names('type'), names('severity'), names('priority')]);
  const statuses = (type: 'story' | 'task') => project.statuses[type].map(({ name, isClosed }) => ({ name, isClosed }));
  return {
    project: { id: project.id, slug: project.slug, name: project.name, admin: project.iAmAdmin, manifest: await isDirectory(join(manifestsRoot, project.slug)) },
    issueTypes,
    severities,
    priorities,
    storyStatuses: statuses('story'),
    taskStatuses: statuses('task'),
    members: project.members.map((member) => member.username),
    pointsRoles: project.roles.filter((role) => role.computable).map((role) => role.name),
    points: project.points.flatMap(({ name, value }) => (value === null ? [] : [{ name, value }])),
    customAttributes: { story: project.customAttributes.story.map((a) => a.name), task: project.customAttributes.task.map((a) => a.name) },
  };
}

function describeProject(project: ProjectEntry, manifestsRoot: string, cwd: string): string {
  const rights = project.admin ? `id ${project.id}, admin` : `id ${project.id}`;
  const manifest = project.manifest ? `manifest ${relative(cwd, join(manifestsRoot, project.slug))}` : 'no manifest';
  return `${project.slug}  ${project.name}  (${rights})  ${manifest}`;
}

export function formatProjectsText(report: ProjectsReport, manifestsRoot: string, cwd: string): string {
  if (report.projects.length === 0) return 'You are not a member of any Taiga project.\n';
  const lines = report.projects.map((project) => `  ${describeProject(project, manifestsRoot, cwd)}`);
  return `Taiga projects you are a member of (${report.projects.length}):\n${lines.join('\n')}\n`;
}

export function formatProjectDetailText(report: ProjectDetailReport, manifestsRoot: string, cwd: string): string {
  const list = (names: string[]) => (names.length > 0 ? names.join(', ') : '(none)');
  const statuses = (entries: StatusEntry[]) => list(entries.map((status) => (status.isClosed ? `${status.name} (closed)` : status.name)));
  return [
    `Project ${describeProject(report.project, manifestsRoot, cwd)}`,
    `Issue types: ${list(report.issueTypes)}`,
    `Severities: ${list(report.severities)}`,
    `Priorities: ${list(report.priorities)}`,
    `User story statuses: ${statuses(report.storyStatuses)}`,
    `Task statuses: ${statuses(report.taskStatuses)}`,
    `Members: ${list(report.members)}`,
    `Roles with points: ${list(report.pointsRoles)}`,
    `Points: ${list(report.points.map((point) => point.name))}`,
    `User story custom attributes: ${list(report.customAttributes.story)}`,
    `Task custom attributes: ${list(report.customAttributes.task)}`,
    '',
  ].join('\n');
}
