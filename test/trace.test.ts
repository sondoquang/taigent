import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ManifestIssue } from '../src/manifest/errors.ts';
import type { TraceReport } from '../src/trace.ts';
import { OFFLINE, startHarness, type Harness } from './support/harness.ts';

interface ErrorOutput {
  error: { kind: string; message: string; issues?: ManifestIssue[] };
}

const BACKLOG = `epics:
  - key: AUTH
    subject: Authentication
    stories:
      - key: AUTH-LOGIN
        subject: Log in with email
        use_case: { as_a: member, i_want_to: log in, so_that: I see my orders }
        scenarios:
          - scenario: Valid login
            given: [a member with a password]
            when: the member logs in
            then: the orders page shows
        tasks:
          - key: AUTH-LOGIN-API
            subject: Login endpoint
      - key: AUTH-RESET
        subject: Reset the password
        use_case: { as_a: member, i_want_to: reset my password, so_that: I can log in again }
        scenarios:
          - scenario: Reset link
            given: [a member who forgot the password]
            when: the member asks for a reset
            then: a reset link is emailed
  - key: REPORTS
    subject: Reports
    stories:
      - key: REPORTS-SALES
        subject: Sales report
        use_case: { as_a: manager, i_want_to: see sales, so_that: I plan stock }
        scenarios:
          - scenario: Monthly sales
            given: [orders this month]
            when: the manager opens the report
            then: the month's sales show
issues:
  - key: BUG-SLOW-LOGIN
    subject: Login takes 10 s
    type: Bug
    severity: Normal
    priority: Normal
`;

const REQUIREMENTS = `stakeholders:
  - id: SH-PO
    name: Lan
    role: Product Owner
    influence: high
    interest: high
  - id: SH-OPS
    name: Minh
requirements:
  - id: BR-1
    statement: Members reorder without calling the shop.
    source: [SH-PO]
    priority: must
    status: approved
    approved_by: SH-PO
  - id: FR-1
    statement: The system shall let a member log in with email and password.
    source: [SH-PO, analysis/elicitation/2026-12-01-kickoff.md]
    priority: must
    status: approved
    approved_by: SH-PO
    acceptance: A member with a valid password reaches the orders page.
    derives_from: [BR-1]
    trace: [AUTH-LOGIN-API]
  - id: FR-2
    statement: Hệ thống phải gửi email đặt lại mật khẩu nhanh và phải ghi log.
    source: [SH-OPS]
    priority: should
    status: proposed
    acceptance: Email đến hộp thư trong 1 phút.
    derives_from: [FR-1]
    trace: [AUTH-RESET]
  - id: NFR-1
    statement: Login shall be fast and user-friendly.
    source: [SH-PO]
    priority: must
    status: approved
    approved_by: SH-PO
    acceptance: Users find it easy.
    trace: [BUG-SLOW-LOGIN]
  - id: FR-3
    statement: The system shall export orders to CSV.
    priority: could
    status: draft
  - id: FR-4
    statement: The system shall print invoices.
    source: [SH-OPS]
    priority: must
    status: proposed
    acceptance: An invoice prints on A4.
  - id: CON-1
    statement: Runs on the existing PostgreSQL 15 cluster.
    source: [SH-OPS]
    status: deferred
questions:
  - id: Q-1
    text: How long does a reset link stay valid?
    ask: SH-OPS
    affects: [FR-2]
    status: open
  - id: Q-2
    text: Do managers log in too?
    affects: [FR-1]
    status: answered
    answer: Yes, with the same form.
changes:
  - id: CR-1
    summary: Log in with Google as well
    requested_by: SH-PO
    affects: [FR-1]
    impact: One more story under AUTH.
    status: proposed
  - id: CR-2
    summary: Drop CSV export
    affects: [FR-3]
    status: rejected
    decided_by: SH-PO
decisions:
  - id: D-1
    gate: baseline
    decision: Baseline v1 for sprint 1.
    by: SH-PO
    on: 2026-12-05
    affects: [FR-1, CR-2, Q-2]
`;

const STATE = JSON.stringify({
  project: { id: 7, slug: 'demo' },
  items: { 'AUTH-LOGIN-API': { type: 'task', id: 301, ref: 42, version: 1 }, 'AUTH-RESET': { type: 'story', id: 205, ref: 17, version: 2 } },
});

async function project(h: Harness, requirements = REQUIREMENTS): Promise<void> {
  await h.writeManifest('demo', 'backlog.yaml', BACKLOG);
  await h.writeManifest('demo', 'requirements.yaml', requirements);
  await h.writeManifest('demo', 'state.json', STATE);
}

test('validate accepts a requirements catalogue whose references and trace keys resolve, offline', async (t) => {
  const h = await startHarness(t);
  await project(h);

  const result = await h.taigent(['validate', '--project', 'demo'], { env: OFFLINE });

  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /taiga[\\/]demo[\\/]requirements\.yaml: ok/);
  assert.deepEqual(h.fake.requests, []);
});

test('trace reports the matrix with Taiga refs, coverage both ways, planning before approval, questions, changes and findings', async (t) => {
  const h = await startHarness(t);
  await project(h);

  const result = await h.taigent(['trace', '--project', 'demo', '--json'], { env: OFFLINE });

  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(h.fake.requests, []);
  const report = result.json<TraceReport>();
  const row = (id: string) => report.requirements.find((entry) => entry.id === id)!;
  assert.deepEqual(row('FR-1').items, [{ key: 'AUTH-LOGIN-API', type: 'task', subject: 'Login endpoint', ref: 42 }]);
  assert.equal(row('FR-1').covered, 'trace');
  // BR-1 traces to nothing itself: FR-1, derived from it, is covered.
  assert.equal(row('BR-1').covered, 'derived');
  assert.equal(row('CON-1').covered, null);
  // Deferred CON-1 is out of play; FR-4 (must) ranks before FR-3 (could).
  assert.deepEqual(report.uncovered, ['FR-4', 'FR-3']);
  // AUTH-LOGIN is traced through its task; REPORTS-SALES by nothing.
  assert.deepEqual(report.untracedStories, [{ key: 'REPORTS-SALES', subject: 'Sales report', epic: 'REPORTS' }]);
  assert.deepEqual(report.unapproved, [{ id: 'FR-2', status: 'proposed', keys: ['AUTH-RESET'] }]);
  assert.deepEqual(
    report.openQuestions.map((question) => [question.id, question.ask, question.items.map((item) => item.ref)]),
    [['Q-1', 'SH-OPS', [17]]],
  );
  // CR-1 touches FR-1 and FR-2, derived from it; the rejected CR-2 is not pending.
  assert.deepEqual(
    report.pendingChanges.map((change) => [change.id, change.impacted, change.items.map((item) => item.key)]),
    [['CR-1', ['FR-1', 'FR-2'], ['AUTH-LOGIN-API', 'AUTH-RESET']]],
  );
  assert.deepEqual(
    report.findings.map((finding) => [finding.id, finding.rule]),
    [
      ['FR-2', 'vague-term'],
      ['FR-2', 'compound'],
      ['NFR-1', 'vague-term'],
      ['NFR-1', 'vague-term'],
      ['NFR-1', 'unmeasured-nfr'],
      ['FR-3', 'no-source'],
    ],
  );
  assert.match(report.findings[0]!.message, /"nhanh"/);
  assert.match(report.findings[2]!.message, /statement uses "user-friendly", "fast"/);
  assert.deepEqual(report.summary, {
    requirements: 7,
    active: 6,
    covered: 4,
    uncovered: 2,
    untracedStories: 1,
    unapproved: 1,
    openQuestions: 1,
    pendingChanges: 1,
    findings: 6,
  });
});

test('trace names a proposed functional requirement without acceptance, and prints the matrix as text', async (t) => {
  const h = await startHarness(t);
  await project(h, REQUIREMENTS.replace('    acceptance: An invoice prints on A4.\n', ''));

  const json = await h.taigent(['trace', '--project', 'demo', '--json'], { env: OFFLINE });
  const text = await h.taigent(['trace', '--project', 'demo'], { env: OFFLINE });

  assert.ok(json.json<TraceReport>().findings.some((finding) => finding.id === 'FR-4' && finding.rule === 'no-acceptance'));
  assert.equal(text.code, 0, text.stderr);
  assert.match(text.stdout, /^ {2}FR-1 \| approved \| must \| AUTH-LOGIN-API #42$/m);
  assert.match(text.stdout, /^ {2}BR-1 \| approved \| must \| – \(covered through derived requirements\)$/m);
  assert.match(text.stdout, /Stories without a requirement:\n {2}REPORTS-SALES \(REPORTS\): Sales report/);
});

test('validate lists every broken rule of requirements.yaml with its path', async (t) => {
  const h = await startHarness(t);
  await h.writeManifest('demo', 'backlog.yaml', BACKLOG);
  await h.writeManifest(
    'demo',
    'requirements.yaml',
    `stakeholders:
  - id: PO
    name: Lan
requirements:
  - id: FR-1
    statement: The system shall log in.
    status: approved
    trace: [AUTH-NOPE]
  - id: FR-1
    statement: Duplicate.
    status: draft
    owner: me
  - id: FR-2
    statement: Derived.
    status: proposed
    approved_by: SH-PO
    derives_from: [FR-2, FR-9]
    source: [SH-NOBODY]
questions:
  - id: Q-1
    text: Why?
    status: answered
changes:
  - id: CR-1
    summary: Change
    status: approved
decisions:
  - id: D-1
    gate: kickoff
    decision: Go
    by: SH-NOBODY
    on: 2026-13-01
    affects: [Q-9]
`,
  );

  const result = await h.taigent(['validate', '--project', 'demo', '--json'], { env: OFFLINE });

  assert.equal(result.code, 4, result.stderr);
  const { error } = result.json<ErrorOutput>();
  assert.deepEqual(
    error.issues?.map((issue) => [issue.path, issue.rule]),
    [
      ['stakeholders[0].id', 'id-format'],
      ['requirements[1].owner', 'known-field'],
      ['requirements[0].approved_by', 'approval'],
      ['requirements[1].id', 'id-unique'],
      ['requirements[2].approved_by', 'approval'],
      ['questions[0].answer', 'answer'],
      ['changes[0].decided_by', 'decision'],
      ['decisions[0].gate', 'value'],
      ['decisions[0].on', 'day'],
      ['requirements[0].trace[0]', 'key-reference'],
      ['requirements[2].source[0]', 'stakeholder-reference'],
      ['requirements[2].approved_by', 'stakeholder-reference'],
      ['requirements[2].derives_from[0]', 'requirement-reference'],
      ['requirements[2].derives_from[1]', 'requirement-reference'],
      ['decisions[0].by', 'stakeholder-reference'],
      ['decisions[0].affects[0]', 'requirement-reference'],
    ],
  );
});

test('trace needs requirements.yaml (exit 4)', async (t) => {
  const h = await startHarness(t);
  await h.writeManifest('demo', 'backlog.yaml', BACKLOG);

  const result = await h.taigent(['trace', '--project', 'demo', '--json'], { env: OFFLINE });

  assert.equal(result.code, 4, result.stderr);
  assert.deepEqual(result.json<ErrorOutput>().error.issues?.map((issue) => [issue.file.replaceAll('\\', '/'), issue.rule]), [['taiga/demo/requirements.yaml', 'file-exists']]);
});
