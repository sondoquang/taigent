// Trace: the offline `trace` command. From requirements.yaml, backlog.yaml and state.json it builds the requirements
// traceability matrix (requirement → backlog items → Taiga refs), the coverage gaps both ways, the open questions and
// pending change requests with the backlog items they touch, and quality findings on each requirement's wording: the
// public INCOSE Guide to Writing Requirements rules and IREB CPRE quality criteria (unambiguous, singular, verifiable,
// traced to a source; docs/research/business-analysis-workflow.md §4.1). Pure: no I/O.

import type { Backlog } from './manifest/backlog.ts';
import {
  ACTIVE_STATUSES,
  PRIORITIES,
  type ChangeStatus,
  type Priority,
  type Requirement,
  type Requirements,
  type RequirementStatus,
  type RequirementType,
} from './manifest/requirements.ts';
import type { ItemType } from './items.ts';

export interface TracedItem {
  key: string;
  type: ItemType;
  subject: string;
  /** Taiga ref once apply created or adopted the item (state.json); absent before. */
  ref?: number;
}

export interface TraceRow {
  id: string;
  type: RequirementType;
  status: RequirementStatus;
  priority?: Priority;
  statement: string;
  /** The backlog items it traces to directly. */
  items: TracedItem[];
  /** `trace`: it traces to backlog items; `derived`: a requirement derived from it does; null: not covered. */
  covered: 'trace' | 'derived' | null;
}

export interface UntracedStory {
  key: string;
  subject: string;
  epic: string;
}

export interface QuestionRow {
  id: string;
  text: string;
  ask?: string;
  affects: string[];
  items: TracedItem[];
}

export interface ChangeRow {
  id: string;
  summary: string;
  status: ChangeStatus;
  affects: string[];
  /** The affected requirements and every requirement derived from them, transitively. */
  impacted: string[];
  items: TracedItem[];
}

export const FINDING_RULES = ['vague-term', 'compound', 'no-acceptance', 'unmeasured-nfr', 'no-source'] as const;
export type FindingRule = (typeof FINDING_RULES)[number];

export interface Finding {
  id: string;
  rule: FindingRule;
  message: string;
}

export interface TraceReport {
  project: string;
  summary: {
    requirements: number;
    active: number;
    covered: number;
    uncovered: number;
    untracedStories: number;
    unapproved: number;
    openQuestions: number;
    pendingChanges: number;
    findings: number;
  };
  requirements: TraceRow[];
  /** Active requirements not covered, by priority (must first, none last), then id. */
  uncovered: string[];
  /** Stories that no active requirement traces to: not the story, its epic, nor one of its tasks. */
  untracedStories: UntracedStory[];
  /** Draft or proposed requirements already traced to backlog items: work planned before approval. */
  unapproved: { id: string; status: RequirementStatus; keys: string[] }[];
  openQuestions: QuestionRow[];
  /** Change requests proposed, or approved and not implemented yet, with the backlog items they touch. */
  pendingChanges: ChangeRow[];
  findings: Finding[];
}

/**
 * Words and phrases that leave a requirement open to interpretation, in English and Vietnamese: INCOSE GtWR v4 R7
 * (vague terms), R8 (escape clauses), R9 (open-ended clauses), R35 (indefinite temporal words), and the subjective,
 * superlative and comparative wording IREB CPRE FL §3.2 warns about. Matched case-insensitively as whole words.
 */
export const VAGUE_TERMS: readonly string[] = [
  // English: subjective, superlative, comparative
  'user-friendly', 'user friendly', 'easy to use', 'easy', 'simple', 'intuitive', 'seamless', 'seamlessly', 'modern',
  'nice', 'best', 'optimal', 'state-of-the-art', 'better', 'faster', 'improved', 'enhanced',
  // English: performance and quality without a measure
  'fast', 'quick', 'quickly', 'efficient', 'efficiently', 'flexible', 'robust', 'scalable', 'high performance',
  'minimal', 'significant', 'adequate', 'sufficient', 'reasonable', 'appropriate',
  // English: open-ended and vague quantities
  'etc', 'etc.', 'and so on', 'but not limited to', 'as a minimum', 'and/or', 'some', 'several', 'many', 'few',
  'approximately', 'approximate', 'normally', 'usually', 'generally', 'provide support', 'eventually', 'instantaneous',
  // English: loopholes and placeholders
  'if possible', 'where possible', 'as appropriate', 'as applicable', 'as needed', 'as necessary', 'if necessary',
  'when necessary', 'as soon as possible', 'asap', 'tbd', 'tbc',
  // Vietnamese
  'nhanh', 'nhanh chóng', 'dễ dùng', 'dễ sử dụng', 'thân thiện', 'trực quan', 'đơn giản', 'hiện đại', 'mượt',
  'tối ưu', 'hiệu quả', 'linh hoạt', 'ổn định', 'tốt nhất', 'tốt hơn', 'phù hợp', 'hợp lý', 'đáng kể', 'tối thiểu',
  'một số', 'vài', 'v.v.', 'v.v', 'vân vân', 'và/hoặc', 'nếu có thể', 'khi cần', 'khi cần thiết', 'nếu cần',
  'tùy trường hợp', 'sớm nhất có thể', 'khoảng', 'thông thường',
];

/** Modal verbs of a requirement statement; more than one usually means several requirements in one (not singular). */
const MODALS = /(?<![\p{L}\p{N}])(shall|must|should|will|phải|cần)(?![\p{L}\p{N}])/giu;

function escape(term: string): string {
  return term.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

/** One whole-word, case-insensitive pattern per term; a term ending in a dot ends at any following character. */
const VAGUE_PATTERNS = VAGUE_TERMS.map((term) => ({
  term,
  pattern: new RegExp(`(?<![\\p{L}\\p{N}])${escape(term)}${term.endsWith('.') ? '' : '(?![\\p{L}\\p{N}])'}`, 'iu'),
}));

/** The vague terms `text` holds, longest first, a term inside a longer one found already left out. */
export function vagueTerms(text: string): string[] {
  const found: string[] = [];
  for (const { term, pattern } of [...VAGUE_PATTERNS].sort((a, b) => b.term.length - a.term.length)) {
    if (!pattern.test(text)) continue;
    const lower = term.toLowerCase();
    if (found.some((longer) => longer.toLowerCase().includes(lower))) continue;
    found.push(term);
  }
  return found;
}

/** Quality findings on one active requirement's wording. */
export function requirementFindings(requirement: Requirement): Finding[] {
  const findings: Finding[] = [];
  const add = (rule: FindingRule, message: string) => findings.push({ id: requirement.id, rule, message });
  for (const [field, text] of [['statement', requirement.statement], ['acceptance', requirement.acceptance]] as const) {
    const terms = vagueTerms(text);
    if (terms.length > 0) add('vague-term', `${field} uses ${terms.map((term) => `"${term}"`).join(', ')}: replace with a measurable or exact wording`);
  }
  const modals = requirement.statement.match(MODALS)?.length ?? 0;
  if (modals > 1) add('compound', `statement has ${modals} modal verbs: split it into one requirement each`);
  const checkable = requirement.type === 'functional' || requirement.type === 'non-functional' || requirement.type === 'business-rule';
  if (checkable && requirement.status !== 'draft' && requirement.acceptance.trim() === '') {
    add('no-acceptance', 'no acceptance criterion: say how a tester tells it is met');
  }
  if (requirement.type === 'non-functional' && !/\d/.test(`${requirement.statement} ${requirement.acceptance}`)) {
    add('unmeasured-nfr', 'no number in the statement or acceptance: give the measure and its target (e.g. 95% of requests under 2 s)');
  }
  if (requirement.source.length === 0) add('no-source', 'no source: name the stakeholder or elicitation notes it comes from');
  return findings;
}

/** Every item of `backlog`, by key, in manifest order. */
function backlogItems(backlog: Backlog | undefined, refs: Readonly<Record<string, number>>): Map<string, TracedItem & { epic?: string; story?: string }> {
  const items = new Map<string, TracedItem & { epic?: string; story?: string }>();
  const add = (key: string, type: ItemType, subject: string, parents: { epic?: string; story?: string } = {}) => {
    const ref = refs[key];
    items.set(key, { key, type, subject, ...(ref !== undefined && { ref }), ...parents });
  };
  for (const epic of backlog?.epics ?? []) {
    add(epic.key, 'epic', epic.subject);
    for (const story of epic.stories) {
      add(story.key, 'story', story.subject, { epic: epic.key });
      for (const task of story.tasks) add(task.key, 'task', task.subject, { epic: epic.key, story: story.key });
    }
  }
  for (const issue of backlog?.issues ?? []) add(issue.key, 'issue', issue.subject);
  return items;
}

const priorityRank = (priority: Priority | undefined) => (priority === undefined ? PRIORITIES.length : PRIORITIES.indexOf(priority));

/**
 * The trace report of project `slug`. `refs` maps backlog keys to Taiga refs (state.json); `backlog` is absent when the
 * project has none yet, which leaves every requirement uncovered.
 */
export function buildTrace(slug: string, catalogue: Requirements, backlog: Backlog | undefined, refs: Readonly<Record<string, number>>): TraceReport {
  const items = backlogItems(backlog, refs);
  const traced = (keys: readonly string[]): TracedItem[] =>
    keys.flatMap((key) => {
      const item = items.get(key);
      if (!item) return [];
      const { epic: _epic, story: _story, ...rest } = item;
      return [rest];
    });
  const active = catalogue.requirements.filter((requirement) => ACTIVE_STATUSES.includes(requirement.status));
  const children = new Map<string, Requirement[]>();
  for (const requirement of active) {
    for (const parent of requirement.derivesFrom) children.set(parent, [...(children.get(parent) ?? []), requirement]);
  }

  // Covered: traced to a backlog item, or a requirement derived from it is covered; `seen` breaks derivation cycles.
  const coverage = new Map<string, TraceRow['covered']>();
  const coveredBy = (requirement: Requirement, seen: Set<string>): TraceRow['covered'] => {
    const known = coverage.get(requirement.id);
    if (known !== undefined) return known;
    if (traced(requirement.trace).length > 0) return 'trace';
    seen.add(requirement.id);
    const derived = (children.get(requirement.id) ?? []).some((child) => !seen.has(child.id) && coveredBy(child, seen) !== null);
    return derived ? 'derived' : null;
  };
  for (const requirement of active) coverage.set(requirement.id, coveredBy(requirement, new Set()));

  const rows: TraceRow[] = catalogue.requirements.map((requirement) => ({
    id: requirement.id,
    type: requirement.type,
    status: requirement.status,
    ...(requirement.priority && { priority: requirement.priority }),
    statement: requirement.statement,
    items: traced(requirement.trace),
    covered: coverage.get(requirement.id) ?? null,
  }));

  const uncovered = active
    .filter((requirement) => coverage.get(requirement.id) === null)
    .sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority) || a.id.localeCompare(b.id, 'en', { numeric: true }))
    .map((requirement) => requirement.id);

  const tracedKeys = new Set(active.flatMap((requirement) => requirement.trace));
  const storiesWithTracedTasks = new Set([...items.values()].flatMap((item) => (item.story !== undefined && tracedKeys.has(item.key) ? [item.story] : [])));
  const untracedStories: UntracedStory[] = [...items.values()]
    .filter((item) => item.type === 'story' && !tracedKeys.has(item.key) && !tracedKeys.has(item.epic!) && !storiesWithTracedTasks.has(item.key))
    .map((story) => ({ key: story.key, subject: story.subject, epic: story.epic! }));

  const unapproved = active
    .filter((requirement) => requirement.status !== 'approved' && requirement.trace.length > 0)
    .map((requirement) => ({ id: requirement.id, status: requirement.status, keys: requirement.trace }));

  const allById = new Map(catalogue.requirements.map((requirement) => [requirement.id, requirement]));
  const keysOf = (ids: readonly string[]) => [...new Set(ids.flatMap((id) => allById.get(id)?.trace ?? []))];
  const openQuestions: QuestionRow[] = catalogue.questions
    .filter((question) => question.status === 'open')
    .map((question) => ({
      id: question.id,
      text: question.text,
      ...(question.ask !== undefined && { ask: question.ask }),
      affects: question.affects,
      items: traced(keysOf(question.affects)),
    }));

  /** `ids` and every active requirement derived from them, transitively, in discovery order. */
  const downstream = (ids: readonly string[]): string[] => {
    const found = new Set<string>();
    const visit = (id: string) => {
      if (found.has(id)) return;
      found.add(id);
      for (const child of children.get(id) ?? []) visit(child.id);
    };
    ids.forEach(visit);
    return [...found];
  };
  const pendingChanges: ChangeRow[] = catalogue.changes
    .filter((change) => change.status === 'proposed' || change.status === 'approved')
    .map((change) => {
      const impacted = downstream(change.affects);
      return { id: change.id, summary: change.summary, status: change.status, affects: change.affects, impacted, items: traced(keysOf(impacted)) };
    });

  const findings = active.flatMap(requirementFindings);
  const covered = active.length - uncovered.length;
  return {
    project: slug,
    summary: {
      requirements: catalogue.requirements.length,
      active: active.length,
      covered,
      uncovered: uncovered.length,
      untracedStories: untracedStories.length,
      unapproved: unapproved.length,
      openQuestions: openQuestions.length,
      pendingChanges: pendingChanges.length,
      findings: findings.length,
    },
    requirements: rows,
    uncovered,
    untracedStories,
    unapproved,
    openQuestions,
    pendingChanges,
    findings,
  };
}

const itemsLabel = (items: readonly TracedItem[]) =>
  items.length === 0 ? '–' : items.map((item) => (item.ref === undefined ? item.key : `${item.key} #${item.ref}`)).join(', ');

/** The report as text: summary, matrix, then each list that is not empty. */
export function formatTraceText(report: TraceReport): string {
  const { summary } = report;
  const lines = [
    `Trace of ${report.project}: ${summary.active} active requirement(s) of ${summary.requirements}, ${summary.covered} covered, ${summary.uncovered} uncovered; ${summary.untracedStories} story(ies) without a requirement; ${summary.openQuestions} open question(s); ${summary.pendingChanges} pending change request(s); ${summary.findings} quality finding(s).`,
    '',
    'Matrix (requirement | status | priority | backlog items):',
  ];
  for (const row of report.requirements) {
    const coverage = row.covered === 'derived' ? ' (covered through derived requirements)' : '';
    lines.push(`  ${row.id} | ${row.status} | ${row.priority ?? '–'} | ${itemsLabel(row.items)}${coverage}`);
  }
  const section = (title: string, entries: readonly string[]) => {
    if (entries.length > 0) lines.push('', title, ...entries.map((entry) => `  ${entry}`));
  };
  section('Uncovered (no backlog item realises them):', report.uncovered);
  section('Stories without a requirement:', report.untracedStories.map((story) => `${story.key} (${story.epic}): ${story.subject}`));
  section('Planned before approval:', report.unapproved.map((entry) => `${entry.id} (${entry.status}) → ${entry.keys.join(', ')}`));
  section(
    'Open questions:',
    report.openQuestions.map((question) => `${question.id}${question.ask ? ` (ask ${question.ask})` : ''}: ${question.text}${question.affects.length > 0 ? ` | affects ${question.affects.join(', ')} → ${itemsLabel(question.items)}` : ''}`),
  );
  section(
    'Pending change requests:',
    report.pendingChanges.map((change) => `${change.id} (${change.status}): ${change.summary} | impacts ${change.impacted.join(', ') || '–'} → ${itemsLabel(change.items)}`),
  );
  section('Quality findings:', report.findings.map((finding) => `${finding.id} [${finding.rule}]: ${finding.message}`));
  return `${lines.join('\n')}\n`;
}
