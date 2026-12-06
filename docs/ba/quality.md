# Requirement quality checklists

The checklists `taiga-ba-specify` writes against and `taiga-ba-check-requirements` verifies with. Sources and their
limits are in [`docs/research/business-analysis-workflow.md`](../research/business-analysis-workflow.md) §4: the
characteristics of ISO/IEC/IEEE 29148 are not public, so these lists come from the public INCOSE *Guide to Writing
Requirements* v4 summary and the IREB CPRE Foundation Level syllabus 3.3.0. Never claim "ISO 29148 conformance".

`npx taigent trace --project <slug>` automates the checks marked **(trace)**, named by the finding rule or report
list it prints. Everything else is checked by reading.

## One requirement

INCOSE C1–C9 and IREB §3.8:

- **Necessary**: it serves a need, a source or a higher-level requirement (`derives_from`, `source`) **(trace: `no-source`)**.
- **Appropriate**: its detail matches its level: a `BR` states an outcome for the business, an `FR` a behaviour of
  the solution; no design inside a `BR`.
- **Unambiguous**: one reading for every audience; every term in `analysis/glossary.md` **(trace: `vague-term`)**.
- **Complete**: conditions, actor, object and outcome are all there; no TBD without a `Q-n`.
- **Singular**: one capability, characteristic or constraint; one modal verb **(trace: `compound`)**.
- **Feasible**: achievable within the constraints (`CON-n`) with acceptable risk; doubts are questions for the team.
- **Verifiable**: `acceptance` says how a tester tells it is met **(trace: `no-acceptance`)**; an `NFR` has a number
  and a unit **(trace: `unmeasured-nfr`)**.
- **Correct**: it says what the source said; reread the cited note line.
- **Conforming**: it follows the wording rules below.
- IREB adds **adequate** (a true and agreed need) and **understandable**; apply all criteria in proportion to the
  requirement's value.

## Wording rules

INCOSE R-rules and IREB §3.2:

- Active voice, the responsible entity as subject: "The system shall …", "Hệ thống phải …" (R2).
- Defined terms only (R4, R36); a new term goes into the glossary first.
- No vague terms ("some", "several", "flexible", "adequate", "efficient", "reasonable", "nhanh", "thân thiện") (R7);
  no escape clauses ("where possible", "as appropriate", "nếu có thể") (R8); no open-ended clauses ("including but not
  limited to", "etc.", "v.v.") (R9) **(trace: `vague-term`)**.
- One thought per sentence: no "and/or", "unless", "but" joining two requirements (R18, R19).
- No unachievable absolutes: 100 % availability, "always", "never" (R26).
- Conditions explicit: "When the cart holds more than 50 items, …" (R27, R28).
- Solution-free, unless a `rationale` justifies constraining the design (R31).
- "each" rather than "all", "any", "both" (R32).
- Quantities with units and ranges; performance measurable (R6, R33, R34).
- No indefinite time words: "eventually", "before", "after", "instantaneous" (R35).
- Each requirement stated once (R30).

## The set

INCOSE C10–C15 and IREB §3.8, over the whole catalogue:

- **Complete**: no known relevant requirement missing. Probe with the models: every entity of the domain model is
  created, read, updated and deleted by some requirement or explicitly not; every state transition has a trigger;
  every actor of the context model has a requirement; every objective of `brief.md` has a `BR` and every `BR` is
  covered **(trace: `uncovered`)**.
- **Consistent**: no two requirements conflict or overlap; one unit per quantity; the glossary's terms everywhere.
- **Non-redundant**: one need, one requirement.
- **Feasible** as a whole, within budget and schedule.
- **Comprehensible**: what is expected of the solution is clear.
- **Able to be validated**: the set leads to the objectives of `brief.md`.
- **Traceable** back (source, parent) and forward (backlog keys) **(trace: matrix, `untracedStories`)**.

## User stories: INVEST and Cohn

Bill Wake's INVEST, for every story `taiga-ba-to-backlog` or `taiga-ba-refine` writes:

- **Independent**: no conceptual overlap; schedulable in any order where possible.
- **Negotiable**: the essence, not a contract of details.
- **Valuable**: value to the user; sliced vertically through the layers, never by layer.
- **Estimable**: understood well enough to size; otherwise a time-boxed spike first.
- **Small**: fits in one Sprint (a few person-days to a few person-weeks).
- **Testable**: a tester could write the test now; NFRs become tests.

Mike Cohn's questions before a story enters a Sprint: who benefits; what outcome it supports and why now; not split
by technical layer; room left for design; the team knows what must be true for it to be done.

## Definition of Ready

The Scrum Guide has no Definition of Ready: it calls an item "ready for selection" when the team can finish it in one
Sprint. The DoR is a **team working agreement**; `brief.md` records the project's. Default, from the Scrum Patterns
"Definition of Ready" pattern, when the team has none:

- immediately actionable by the team;
- valuable;
- discussed by the Product Owner and the Developers;
- estimated by the Developers;
- testable, with the Product Owner's acceptance scenarios;
- small enough for the Sprint;
- external dependencies resolved or planned.

Example Mapping adds: many rules on one story → split it; many open questions → not ready.

## Acceptance scenarios (Gherkin)

Cucumber's rules, for every scenario of the user story format (`docs/taiga/conventions.md` §6.1):

- One business rule per `Rule`; each scenario a concrete example of one rule; 3–5 steps.
- `Given`: a known state, usually in the past, no user interaction.
- `When`: exactly one event or action.
- `Then`: an outcome the user or an external system can observe (screen, report, message), not a database row.
- Precise domain language with concrete values ("my balance is 430 000 đ"), never placeholders.
- What, not how: the wording survives a change of implementation.
- Shared `Given` steps belong in the story's context, not repeated.
- An unknown outcome is a question (`Q-n`), not a scenario.

## Non-functional requirements

IREB recommends the ISO/IEC 25010 quality characteristics as a checklist (functional suitability, performance
efficiency, compatibility, usability, reliability, security, maintainability, portability). For each that matters:
an `NFR` with the measure, the target and the condition, e.g. "95 % of searches return within 2 s with 500 concurrent
users". Constraints (`CON`) come from technical, legal, organisational, cultural and environmental limits.
