// Manifest module: loads and validates `taiga/<slug>/requirements.yaml`, the Business Analyst's requirements catalogue
// (stakeholders, requirements, open questions, change requests, decisions). No network I/O. A requirement's type is
// the prefix of its id (`FR-3` is functional); `trace` names the backlog items that realise it and is checked against
// the loaded backlog. Approvals and decisions name the stakeholder who gave them: an agent records them only on that
// stakeholder's word.

import { parseDay } from '../days.ts';
import { isRecord } from '../guards.ts';
import { backlogKeys, type Backlog } from './backlog.ts';
import { ManifestError, type ManifestIssue } from './errors.ts';
import type { LoadContext } from './manifests.ts';
import { readManifestYaml } from './yaml.ts';

export const REQUIREMENTS_FILE = 'requirements.yaml';

/** Requirement id prefix → requirement type (BABOK requirements classification, plus rules and constraints). */
export const REQUIREMENT_TYPES = {
  BR: 'business',
  SR: 'stakeholder',
  FR: 'functional',
  NFR: 'non-functional',
  TR: 'transition',
  RULE: 'business-rule',
  CON: 'constraint',
} as const;
export type RequirementPrefix = keyof typeof REQUIREMENT_TYPES;
export type RequirementType = (typeof REQUIREMENT_TYPES)[RequirementPrefix];

/** `FR-3`, `NFR-12`, `FR-3.1` (a requirement decomposed from FR-3). */
export const REQUIREMENT_ID_PATTERN = new RegExp(`^(${Object.keys(REQUIREMENT_TYPES).join('|')})-\\d+(?:\\.\\d+)*$`);
/** `SH-PO`, `SH-OPS-LEAD`. */
export const STAKEHOLDER_ID_PATTERN = /^SH-[A-Z0-9]+(?:-[A-Z0-9]+)*$/;
export const QUESTION_ID_PATTERN = /^Q-\d+$/;
export const CHANGE_ID_PATTERN = /^CR-\d+$/;
export const DECISION_ID_PATTERN = /^D-\d+$/;

/** MoSCoW, in rank order. */
export const PRIORITIES = ['must', 'should', 'could', 'wont'] as const;
export type Priority = (typeof PRIORITIES)[number];

/** Draft (captured), proposed (put to the stakeholders), approved (by `approved_by`), deferred, rejected. */
export const REQUIREMENT_STATUSES = ['draft', 'proposed', 'approved', 'deferred', 'rejected'] as const;
export type RequirementStatus = (typeof REQUIREMENT_STATUSES)[number];
/** Statuses of requirements still in play: the ones coverage and quality look at. */
export const ACTIVE_STATUSES: readonly RequirementStatus[] = ['draft', 'proposed', 'approved'];

export const LEVELS = ['low', 'medium', 'high'] as const;
export type Level = (typeof LEVELS)[number];

export const QUESTION_STATUSES = ['open', 'answered'] as const;
export type QuestionStatus = (typeof QUESTION_STATUSES)[number];

export const CHANGE_STATUSES = ['proposed', 'approved', 'rejected', 'implemented'] as const;
export type ChangeStatus = (typeof CHANGE_STATUSES)[number];
/** Change statuses that need `decided_by`. */
const DECIDED: readonly ChangeStatus[] = ['approved', 'rejected', 'implemented'];

/** The human gates of the BA workflow a decision may pass (docs/ba/workflow.md). */
export const GATES = ['scope', 'governance', 'elicitation', 'baseline', 'ready', 'change', 'signoff'] as const;
export type Gate = (typeof GATES)[number];

export interface Stakeholder {
  id: string;
  name: string;
  role: string;
  influence?: Level;
  interest?: Level;
}

export interface Requirement {
  id: string;
  type: RequirementType;
  statement: string;
  rationale: string;
  /** Where it came from: stakeholder ids, elicitation notes, documents. */
  source: string[];
  priority?: Priority;
  status: RequirementStatus;
  /** The stakeholder who approved it; set exactly when `status` is approved. */
  approvedBy?: string;
  /** How to tell it is met (fit criterion); empty when not written yet. */
  acceptance: string;
  derivesFrom: string[];
  dependsOn: string[];
  /** Backlog keys (epic, story, task or issue) that realise it. */
  trace: string[];
}

export interface Question {
  id: string;
  text: string;
  /** The stakeholder expected to answer. */
  ask?: string;
  affects: string[];
  status: QuestionStatus;
  answer: string;
}

export interface Change {
  id: string;
  summary: string;
  requestedBy?: string;
  affects: string[];
  impact: string;
  status: ChangeStatus;
  decidedBy?: string;
}

/** A decision a stakeholder took: a gate passed, a conflict resolved, a priority set. */
export interface Decision {
  id: string;
  gate?: Gate;
  decision: string;
  /** The stakeholder who decided. */
  by: string;
  /** The day, YYYY-MM-DD. */
  on: string;
  /** Requirement, question and change request ids it settles. */
  affects: string[];
}

export interface Requirements {
  stakeholders: Stakeholder[];
  requirements: Requirement[];
  questions: Question[];
  changes: Change[];
  decisions: Decision[];
}

const TOP_FIELDS = ['stakeholders', 'requirements', 'questions', 'changes', 'decisions'] as const;
const STAKEHOLDER_FIELDS = ['id', 'name', 'role', 'influence', 'interest'];
const REQUIREMENT_FIELDS = ['id', 'statement', 'rationale', 'source', 'priority', 'status', 'approved_by', 'acceptance', 'derives_from', 'depends_on', 'trace'];
const QUESTION_FIELDS = ['id', 'text', 'ask', 'affects', 'status', 'answer'];
const CHANGE_FIELDS = ['id', 'summary', 'requested_by', 'affects', 'impact', 'status', 'decided_by'];
const DECISION_FIELDS = ['id', 'gate', 'decision', 'by', 'on', 'affects'];

/** Every key of `backlog`, issues included: the items a requirement may trace to. */
export function traceableKeys(backlog: Backlog): Set<string> {
  const keys = backlogKeys(backlog);
  for (const issue of backlog.issues) keys.add(issue.key);
  return keys;
}

/** The type of a requirement id that matches REQUIREMENT_ID_PATTERN. */
export function requirementType(id: string): RequirementType {
  return REQUIREMENT_TYPES[id.slice(0, id.indexOf('-')) as RequirementPrefix];
}

/** Reads and validates requirements.yaml at `path`; trace keys are checked against the loaded backlog. */
export async function loadRequirements(path: string, context: Pick<LoadContext, 'loaded' | 'invalid'>): Promise<Requirements> {
  return checkRequirements(await readManifestYaml(path), path, context);
}

/** Validates `doc`, the parsed content of requirements.yaml at `path`; throws ManifestError listing every issue. */
export function checkRequirements(doc: unknown, path: string, context: Pick<LoadContext, 'loaded' | 'invalid'>): Requirements {
  const issues: ManifestIssue[] = [];
  const issue = (at: string, rule: string, message: string) => issues.push({ file: path, path: at, rule, message });

  if (!isRecord(doc)) {
    issue('', 'type', 'requirements must be a mapping with `stakeholders`, `requirements`, `questions`, `changes` and/or `decisions` lists');
    throw new ManifestError(issues);
  }
  for (const field of Object.keys(doc)) {
    if (!(TOP_FIELDS as readonly string[]).includes(field)) issue(field, 'known-field', `unknown requirements field \`${field}\``);
  }
  const lists: Record<(typeof TOP_FIELDS)[number], unknown[]> = { stakeholders: [], requirements: [], questions: [], changes: [], decisions: [] };
  for (const name of TOP_FIELDS) {
    const list = doc[name] ?? [];
    if (Array.isArray(list)) lists[name] = list;
    else issue(name, 'type', 'must be a list');
  }
  if (issues.length > 0) throw new ManifestError(issues);

  const ids = new Map<string, string>();
  /** Rule `id-format` and `id-unique`: one id per entry, unique across the whole file. */
  const checkId = (id: unknown, at: string, pattern: RegExp, example: string): id is string => {
    if (typeof id !== 'string' || !pattern.test(id)) {
      issue(at, 'id-format', `id must match ${pattern}, e.g. ${example}`);
      return false;
    }
    const first = ids.get(id);
    if (first !== undefined) issue(at, 'id-unique', `duplicate id ${id} (first used at ${first})`);
    else ids.set(id, at);
    return true;
  };
  const text = (value: unknown, at: string, required: boolean): string => {
    if (value === undefined && !required) return '';
    if (typeof value !== 'string' || (required && value.trim() === '')) {
      issue(at, required ? 'required' : 'type', required ? 'a non-empty text is required' : 'must be a text');
      return '';
    }
    return value;
  };
  const list = (value: unknown, at: string): string[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string' && entry !== '')) {
      issue(at, 'type', 'must be a list of non-empty texts');
      return [];
    }
    return value as string[];
  };
  const oneOf = <T extends string>(value: unknown, at: string, values: readonly T[], required: boolean): T | undefined => {
    if (value === undefined && !required) return undefined;
    if (!values.includes(value as T)) issue(at, 'value', `must be one of ${values.join(', ')}`);
    return value as T;
  };
  const knownFields = (raw: Record<string, unknown>, at: string, fields: readonly string[], what: string) => {
    for (const field of Object.keys(raw)) {
      if (!fields.includes(field)) issue(`${at}.${field}`, 'known-field', `unknown ${what} field \`${field}\``);
    }
  };
  const entries = (name: (typeof TOP_FIELDS)[number], what: string, fields: readonly string[]) =>
    lists[name].flatMap((raw, index) => {
      const at = `${name}[${index}]`;
      if (!isRecord(raw)) {
        issue(at, 'type', `${what} must be a mapping`);
        return [];
      }
      knownFields(raw, at, fields, what);
      return [{ raw, at }];
    });

  const stakeholders: Stakeholder[] = entries('stakeholders', 'stakeholder', STAKEHOLDER_FIELDS).map(({ raw, at }) => {
    checkId(raw.id, `${at}.id`, STAKEHOLDER_ID_PATTERN, 'SH-PO');
    const influence = oneOf(raw.influence, `${at}.influence`, LEVELS, false);
    const interest = oneOf(raw.interest, `${at}.interest`, LEVELS, false);
    return {
      id: raw.id as string,
      name: text(raw.name, `${at}.name`, true),
      role: text(raw.role, `${at}.role`, false),
      ...(influence && { influence }),
      ...(interest && { interest }),
    };
  });

  const requirementEntries = entries('requirements', 'requirement', REQUIREMENT_FIELDS);
  const requirements: Requirement[] = requirementEntries.map(({ raw, at }) => {
    const valid = checkId(raw.id, `${at}.id`, REQUIREMENT_ID_PATTERN, 'FR-1');
    const status = oneOf(raw.status, `${at}.status`, REQUIREMENT_STATUSES, true);
    const priority = oneOf(raw.priority, `${at}.priority`, PRIORITIES, false);
    const approvedBy = raw.approved_by === undefined ? undefined : text(raw.approved_by, `${at}.approved_by`, true);
    if (status === 'approved' && approvedBy === undefined) {
      issue(`${at}.approved_by`, 'approval', 'an approved requirement names the stakeholder who approved it (approved_by)');
    } else if (status !== 'approved' && approvedBy !== undefined) {
      issue(`${at}.approved_by`, 'approval', 'approved_by is set only on an approved requirement');
    }
    return {
      id: raw.id as string,
      type: valid ? requirementType(raw.id as string) : 'functional',
      statement: text(raw.statement, `${at}.statement`, true),
      rationale: text(raw.rationale, `${at}.rationale`, false),
      source: list(raw.source, `${at}.source`),
      ...(priority && { priority }),
      status: status as RequirementStatus,
      ...(approvedBy !== undefined && { approvedBy }),
      acceptance: text(raw.acceptance, `${at}.acceptance`, false),
      derivesFrom: list(raw.derives_from, `${at}.derives_from`),
      dependsOn: list(raw.depends_on, `${at}.depends_on`),
      trace: list(raw.trace, `${at}.trace`),
    };
  });

  const questionEntries = entries('questions', 'question', QUESTION_FIELDS);
  const questions: Question[] = questionEntries.map(({ raw, at }) => {
    checkId(raw.id, `${at}.id`, QUESTION_ID_PATTERN, 'Q-1');
    const status = oneOf(raw.status, `${at}.status`, QUESTION_STATUSES, true);
    const answer = text(raw.answer, `${at}.answer`, false);
    if (status === 'answered' && answer.trim() === '') issue(`${at}.answer`, 'answer', 'an answered question records its answer');
    return {
      id: raw.id as string,
      text: text(raw.text, `${at}.text`, true),
      ...(raw.ask !== undefined && { ask: text(raw.ask, `${at}.ask`, true) }),
      affects: list(raw.affects, `${at}.affects`),
      status: status as QuestionStatus,
      answer,
    };
  });

  const changeEntries = entries('changes', 'change request', CHANGE_FIELDS);
  const changes: Change[] = changeEntries.map(({ raw, at }) => {
    checkId(raw.id, `${at}.id`, CHANGE_ID_PATTERN, 'CR-1');
    const status = oneOf(raw.status, `${at}.status`, CHANGE_STATUSES, true);
    const decidedBy = raw.decided_by === undefined ? undefined : text(raw.decided_by, `${at}.decided_by`, true);
    if (status !== undefined && DECIDED.includes(status) && decidedBy === undefined) {
      issue(`${at}.decided_by`, 'decision', `a change request ${status} names the stakeholder who decided it (decided_by)`);
    } else if (status === 'proposed' && decidedBy !== undefined) {
      issue(`${at}.decided_by`, 'decision', 'decided_by is set only once the change request is decided');
    }
    return {
      id: raw.id as string,
      summary: text(raw.summary, `${at}.summary`, true),
      ...(raw.requested_by !== undefined && { requestedBy: text(raw.requested_by, `${at}.requested_by`, true) }),
      affects: list(raw.affects, `${at}.affects`),
      impact: text(raw.impact, `${at}.impact`, false),
      status: status as ChangeStatus,
      ...(decidedBy !== undefined && { decidedBy }),
    };
  });

  const decisionEntries = entries('decisions', 'decision', DECISION_FIELDS);
  const decisions: Decision[] = decisionEntries.map(({ raw, at }) => {
    checkId(raw.id, `${at}.id`, DECISION_ID_PATTERN, 'D-1');
    const gate = oneOf(raw.gate, `${at}.gate`, GATES, false);
    if (typeof raw.on !== 'string' || !parseDay(raw.on)) issue(`${at}.on`, 'day', 'on must be the day of the decision, YYYY-MM-DD');
    return {
      id: raw.id as string,
      ...(gate && { gate }),
      decision: text(raw.decision, `${at}.decision`, true),
      by: text(raw.by, `${at}.by`, true),
      on: raw.on as string,
      affects: list(raw.affects, `${at}.affects`),
    };
  });

  // References, once every id is known.
  const stakeholderIds = new Set(stakeholders.map((stakeholder) => stakeholder.id));
  const requirementIds = new Set(requirements.map((requirement) => requirement.id));
  const stakeholderRef = (id: string | undefined, at: string) => {
    if (id !== undefined && id !== '' && !stakeholderIds.has(id)) issue(at, 'stakeholder-reference', `no stakeholder with id ${id} in stakeholders`);
  };
  const requirementRefs = (refs: readonly string[], at: string, self?: string) => {
    for (const [index, id] of refs.entries()) {
      if (id === self) issue(`${at}[${index}]`, 'requirement-reference', `${id} cannot refer to itself`);
      else if (!requirementIds.has(id)) issue(`${at}[${index}]`, 'requirement-reference', `no requirement with id ${id} in requirements`);
    }
  };
  // Trace keys are only meaningful against a valid backlog; an invalid one already reports its issues.
  const checkKeys = !context.invalid.has('backlog');
  const keys = context.loaded.backlog ? traceableKeys(context.loaded.backlog) : new Set<string>();

  for (const [index, requirement] of requirements.entries()) {
    const at = requirementEntries[index]!.at;
    for (const [i, source] of requirement.source.entries()) {
      if (STAKEHOLDER_ID_PATTERN.test(source)) stakeholderRef(source, `${at}.source[${i}]`);
    }
    stakeholderRef(requirement.approvedBy, `${at}.approved_by`);
    requirementRefs(requirement.derivesFrom, `${at}.derives_from`, requirement.id);
    requirementRefs(requirement.dependsOn, `${at}.depends_on`, requirement.id);
    if (!checkKeys) continue;
    for (const [i, key] of requirement.trace.entries()) {
      if (!keys.has(key)) issue(`${at}.trace[${i}]`, 'key-reference', `no epic, story, task or issue with key ${key} in backlog.yaml`);
    }
  }
  for (const [index, question] of questions.entries()) {
    const at = questionEntries[index]!.at;
    stakeholderRef(question.ask, `${at}.ask`);
    requirementRefs(question.affects, `${at}.affects`);
  }
  for (const [index, change] of changes.entries()) {
    const at = changeEntries[index]!.at;
    stakeholderRef(change.requestedBy, `${at}.requested_by`);
    stakeholderRef(change.decidedBy, `${at}.decided_by`);
    requirementRefs(change.affects, `${at}.affects`);
  }
  const settled = new Set([...requirementIds, ...questions.map((question) => question.id), ...changes.map((change) => change.id)]);
  for (const [index, decision] of decisions.entries()) {
    const at = decisionEntries[index]!.at;
    stakeholderRef(decision.by, `${at}.by`);
    for (const [i, id] of decision.affects.entries()) {
      if (!settled.has(id)) issue(`${at}.affects[${i}]`, 'requirement-reference', `no requirement, question or change request with id ${id}`);
    }
  }

  if (issues.length > 0) throw new ManifestError(issues);
  return { stakeholders, requirements, questions, changes, decisions };
}
