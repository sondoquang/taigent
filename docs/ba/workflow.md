# Business analysis workflow

The end-to-end work of a Business Analyst (BA) on a Taiga project, from the first stakeholder contact to tickets on
Taiga and the daily follow-up, as the `taiga-ba-*` skills run it. Every BA skill reads this page first. The evidence
behind it (BABOK v3 task cards, IREB CPRE, INCOSE, PMI-PBA, Scrum and Kanban Guides, Example Mapping, story mapping,
NIST and OWASP on AI risks) is in [`docs/research/business-analysis-workflow.md`](../research/business-analysis-workflow.md).

## Rules every BA skill follows

1. **Sources or questions.** Every requirement, rule, model element and fact the agent writes names its source: a
   stakeholder id, an elicitation note line (`analysis/elicitation/2026-12-01-kickoff.md#L14`) or a document. What
   nobody has said is an **open question** (`Q-n`), never an assumption written as a fact.
2. **Humans decide; the agent records.** Scope, governance, priority, approval, change decisions, readiness and
   sign-off belong to the stakeholders named in the catalogue. The agent proposes with reasons, then records only what
   a stakeholder stated, with who and when: `approved_by` on a requirement, `decided_by` on a change request, and a
   `decisions` entry (`D-n`) for every gate. A user saying "approve it" for themselves records them as the decider only
   when they are that stakeholder; otherwise ask who decided.
3. **Taiga writes go through the existing chain.** BA skills write repository files only. Backlog items reach Taiga
   through `taiga-plan-backlog` → `taiga-review-backlog` → `taiga-apply-backlog` (plan → review → apply,
   `docs/taiga/conventions.md` §1); Taiga is read with `taigent snapshot`, `taigent metrics`, `taigent tickets` and the
   Taiga MCP read tools.
4. **Validate after every edit.** After editing `requirements.yaml` (or `backlog.yaml`), run
   `npx taigent validate --project <slug>` until it exits 0, then `npx taigent trace --project <slug>` to see coverage
   and quality.
5. **The user's language.** Artifacts are written in the language of the sources (Vietnamese sources, Vietnamese
   artifacts); ids, YAML field names and Gherkin keywords stay in English.
6. **Confidential input stays local.** Transcripts, emails and personal data go into the repository only as far as the
   artifact needs them: stakeholder entries hold name, role, influence and interest, nothing more.

Each skill runs from the **project root** (the directory holding `taiga/`). The docs it names live in the **taigent
root**: the project root when its `package.json` has `taigent` as `name`, else `node_modules/taigent/`, else the global
install (the `taigent` folder in the directory `npm root -g` prints).

## Artifacts

One folder per Taiga project, beside its backlog manifest, committed to git:

```
taiga/<slug>/
  requirements.yaml          # the catalogue: stakeholders, requirements, questions, change requests, decisions
  backlog.yaml               # epics → stories → tasks, issues (taiga-plan-backlog)
  analysis/
    brief.md                 # problem, objectives and KPIs, scope, stakeholders, governance, BA approach
    glossary.md              # domain terms
    elicitation/<date>-<topic>.md   # session plan, then notes with numbered lines
    models/<name>.md         # context, process (as-is / to-be), use cases, domain, states, decision tables
    srs.md                   # the specification document rendered from the catalogue
    story-map.md             # backbone, stories by release slice
    reviews/<date>-<kind>.md # verification findings, prioritisation proposals
    refinement/<date>.md     # example maps and readiness per story
    changes/CR-<n>.md        # impact analysis of one change request
    uat/<release>.md         # UAT plan, cases, results, sign-off
    release-notes/<release>.md
    evaluation/<period>.md   # measures against the objectives of brief.md
```

`requirements.yaml` is a manifest: `taigent validate` checks it and `taigent trace` reports on it (schema in
`docs/cli.md` §Requirements). The Markdown files follow the templates in [`templates/`](templates/). Any of them can
be published to the Taiga wiki with `taiga-upload-docs` (`docs.yaml`).

### The catalogue

- **Ids** never change once written. The prefix is the type: `BR` business, `SR` stakeholder, `FR` functional, `NFR`
  non-functional, `TR` transition, `RULE` business rule, `CON` constraint; `FR-3.1` is decomposed from `FR-3`.
  Stakeholders are `SH-<NAME>`, questions `Q-n`, change requests `CR-n`, decisions `D-n`.
- **Requirement status**: `draft` (captured from a source) → `proposed` (worded, with acceptance, put to the
  stakeholders) → `approved` (by `approved_by`, after a `baseline` decision) ; `deferred` and `rejected` leave play.
  `derives_from` links a requirement to its parent (an `FR` to the `BR` it serves); `trace` lists the backlog keys
  that realise it.
- **Covered**: an active requirement traced to a backlog item, or one a covered requirement derives from. A `BR` is
  covered through the `FR`/`SR` derived from it.

## The flow

```mermaid
flowchart TD
  D[taiga-ba-discover<br/>brief, stakeholders, BR] -->|gate: scope, governance| E[taiga-ba-elicit<br/>notes, draft requirements, questions]
  E -->|gate: elicitation| M[taiga-ba-model<br/>models, rules, glossary]
  M --> S[taiga-ba-specify<br/>wording, acceptance, NFR, srs.md]
  E --> S
  S --> C[taiga-ba-check-requirements<br/>findings]
  C -->|fixes| S
  C --> P[taiga-ba-prioritize<br/>MoSCoW, approval]
  P -->|gate: baseline| B[taiga-ba-to-backlog<br/>story map, backlog.yaml, trace]
  B --> R[taiga-review-backlog]
  R --> A[taiga-apply-backlog]
  A --> F[taiga-ba-refine<br/>example maps, DoR]
  F -->|gate: ready| U[taiga-ba-uat<br/>cases, results, release notes, evaluation]
  U -->|gate: signoff| X((release))
  CR[taiga-ba-change-request<br/>impact by trace] -->|gate: change| S
  F -. questions .-> E
  U -. gaps .-> CR
```

| Phase (BABOK KA) | Skill | Reads | Writes | Done when | Gate after (`decisions.gate`) |
|---|---|---|---|---|---|
| Initiation, planning (Strategy Analysis; Planning and Monitoring) | `taiga-ba-discover` | brief, emails, existing docs | `brief.md`, `glossary.md`, stakeholders and `BR` in the catalogue | every objective has a KPI and target; scope lists Out items; each gate has a named approver | `scope`, `governance`: sponsor / PO |
| Elicitation (Elicitation and Collaboration) | `taiga-ba-elicit` | stakeholders, brief, transcripts | `elicitation/<date>-<topic>.md`, `draft` requirements, `Q-n`, glossary terms | every candidate cites a note line; every conflict is a question with an owner | `elicitation`: participants confirm the notes |
| Analysis and modelling (RADD 7.1, 7.4) | `taiga-ba-model` | confirmed notes, catalogue | `models/*.md`, `RULE-n`, derived requirements, glossary | models use glossary terms; every rule has a source; each gap is a question | none |
| Specification (RADD 7.1) | `taiga-ba-specify` | models, notes, answers | catalogue wording and acceptance (`proposed`), `srs.md` | every active `FR`/`NFR`/`RULE` has acceptance; every `NFR` a measure | none |
| Verification (RADD 7.2) and validation (7.3) | `taiga-ba-check-requirements` | catalogue, models, glossary, backlog | `reviews/<date>-verification.md` | no blocking finding, or each waived with a reason | none |
| Prioritisation and approval (Life Cycle 5.3, 5.5) | `taiga-ba-prioritize` | catalogue, brief | priorities, `approved` + `approved_by`, `D-n` | each `must` ties to an objective; Musts within the agreed effort share | `baseline`: PO / sponsor |
| Backlog hand-off (Scrum PO; Life Cycle 5.1) | `taiga-ba-to-backlog` | approved catalogue, models | `story-map.md`, `backlog.yaml` (via `taiga-plan-backlog`), `trace` | `taigent trace`: no uncovered approved `must`/`should`; nothing planned before approval unexplained | review + apply (existing) |
| Refinement (Agile Extension 7.1; Example Mapping; DoR) | `taiga-ba-refine` | top stories on Taiga, catalogue | `refinement/<date>.md`, story edits via `taiga-plan-backlog` | each story meets the team's DoR or has open questions with owners | `ready`: team and PO |
| Change (Life Cycle 5.4) | `taiga-ba-change-request` | the request, catalogue, trace, Taiga status | `CR-n`, `changes/CR-n.md` | every impacted id and backlog item listed, or named untraced; recommendation given | `change`: PO or change board |
| UAT, release, evaluation (PMI-PBA D5; Solution Evaluation) | `taiga-ba-uat` | stories of the release on Taiga, scenarios, brief | `uat/<release>.md`, `release-notes/<release>.md`, `evaluation/<period>.md`, bugs via `taiga-plan-backlog` | every story of the release has cases and a result; each gap is a bug or a CR | `signoff`: business owner |
| Every day | `taiga-ba-daily` | catalogue, trace, metrics, tickets | nothing | the agenda lists every open question to chase, pending decision and gap | none |

## Cadence: Scrum, Kanban, linear

`brief.md` records which one the project runs (the BA approach); it changes **when** the just-in-time skills run, not
what they produce.

| Work | Scrum | Kanban | Linear (contract, regulator) |
|---|---|---|---|
| discover | before the first Sprint; again when the Product Goal changes | before the board starts; policies and service level expectation are part of it | once, signed off |
| elicit, model, specify | continuous, for the items near the top; Sprint Review is a fixed elicitation point | continuous, as items approach the start column | up front, for the whole scope |
| check, prioritize | before refinement; the PO orders the backlog | at replenishment, within WIP limits | one baseline, signed off |
| refine | every Sprint, before Sprint Planning (Example Mapping: one story, 25 minutes); then `taiga-plan-sprint` puts the ready stories into the sprint | before an item enters the started state (an explicit policy) | not used |
| change-request | a new or changed backlog item the PO orders; nothing that endangers the Sprint Goal | a new item; policies decide whether it jumps the queue | change control board decides |
| uat | inside the Sprint, against the Definition of Done | per item at the finish point | one acceptance test phase |

Up front, whatever the cadence: problem, objectives, scope, stakeholders and governance, glossary seed, context model,
story map backbone, cross-cutting NFRs and constraints, the prioritisation scheme. Just in time: story elaboration,
example maps, splitting, the readiness check, UAT cases, change assessments.

## The daily loop

`taiga-ba-daily` builds the day's agenda: the next workflow step whose gate or artifact is missing, open questions
grouped by the stakeholder to ask, change requests waiting for a decision, coverage gaps and quality findings
(`taigent trace`), items awaiting review or pending clarification and requirement changes on Taiga (`taigent metrics`,
Business Analyst section), and the BA's own tickets (`taigent tickets`). Status reports and ticket moves stay with
`taiga-status-report`, `taiga-my-tickets`, `taiga-dashboard` and `taiga-update-ticket`.

## From story to code

The workflow ends where development starts, and the BA may run it entirely outside the code repository: Taiga
holds what a developer needs. In the code repository, `taiga-ticket-context` reads one story, task or issue from
Taiga (`taigent show`: description and acceptance criteria, tasks, parent story, sprint, attachments, comments), adds
the requirements and analysis traced to it when the repository holds `requirements.yaml`, and writes a brief that
quotes the criteria verbatim and names the gaps. Then the developer chooses how to work. The workflow prescribes
no engineering skill and no order: `grill-me`, `grill-with-docs`, `wayfinder`, `prototype`, `to-spec` and `to-tickets`,
`tdd`, `implement`, `diagnosing-bugs` and others are all options. `taigent setup --project` installs them beside the
Taigent skills, and `/setup-matt-pocock-skills` sets the repository's issue tracker for them once.

What development learns comes back through the same doors as everything else:

- a new task or bug goes through `taiga-plan-backlog`, then review and apply;
- a change to agreed scope or criteria goes to the BA, as a question on the story or a `taiga-ba-change-request`;
- decisions and links (spec, issues, PR) go onto the story or task as a comment (`taigent comment`);
- status moves on stories and tasks go through `taiga-update-ticket`.

## Where the agent helps, and where it stops

| Phase | The agent drafts | A human decides |
|---|---|---|
| Initiation | problem statement, objectives and KPI candidates, risks, from supplied documents | whether to start, objectives, scope |
| Planning | stakeholder list, RACI, BA approach | who is a stakeholder, who decides what |
| Elicitation | question sets, notes from transcripts, candidates, questions | running the conversation, confirming notes, resolving conflicts |
| Modelling | glossary, rules, process, data and state models; inconsistencies | which model is the agreed truth, design options |
| Specification | wording, Gherkin, NFR measures, splits; lint | accepting the wording |
| Verification, validation | findings by checklist | validation and approval |
| Backlog | MoSCoW proposal with reasons, the manifest | the order of the backlog, applying to Taiga |
| Change | impact from the trace matrix, the assessment | accept, defer, reject |
| Delivery | refinement packs, example maps, UAT cases, release notes | readiness vote, UAT pass/fail, sign-off |
| Evaluation | measures from exported data, limitations | actions and their funding |

The risks behind the right-hand column: confabulated facts and rules (rule 1: sources or questions), automation bias
(reviewers see findings and diffs, not a "pass"), excessive agency (rule 3: plan → review → apply), and leaking
confidential input (rule 6).
