---
name: taiga-ba-check-requirements
description: "Requirements verification and validation: checks every requirement and the whole set against the INCOSE/IREB quality criteria, wording rules, INVEST and Gherkin rules, models and glossary, and coverage of the objectives; writes a findings report by id. Use when asked to review, check, verify, validate or audit requirements, an SRS or user stories for ambiguity, gaps, conflicts or testability."
allowed-tools: Bash(npx taigent validate *) Bash(npx taigent trace *) Bash(npx taigent preview *) PowerShell(npx taigent validate *) PowerShell(npx taigent trace *) PowerShell(npx taigent preview *)
---

# BA check requirements

Verify the requirements (well formed, individually and as a set) and validate them (they lead to the objectives).
Writes `taiga/<slug>/analysis/reviews/<YYYY-MM-DD>-verification.md`. It records findings and proposes fixes; it
changes no requirement and no story.

## 0. Before you start

In the taigent root, read `docs/ba/workflow.md` (its Rules hold for every step), `docs/ba/quality.md` (every checklist
you apply) and `docs/ba/templates/verification.md`. Slug as the workflow says. Read `requirements.yaml`,
`analysis/brief.md`, `analysis/glossary.md` and the models. Scope: the ids the user names, else every active
requirement.

## 1. Run the automated checks

Run, each alone in its shell call: `npx taigent validate --project <slug>` (exit 4: list its issues as blocking
findings and go on with what loads; fixing them is `taiga-ba-specify`'s job), then
`npx taigent trace --project <slug> --json`. Copy into the report its summary, every finding on a requirement in scope,
the uncovered requirements, the stories without a requirement and the requirements planned before approval. When
`backlog.yaml` exists, run `npx taigent preview --project <slug>` to read the stories as Taiga will receive them.

## 2. Check each requirement

Apply every item of "One requirement" and "Wording rules" in `docs/ba/quality.md` to each requirement in scope,
reading its cited source lines for **correct** and **adequate**. Each failure is one finding: id, check, severity
(blocking / major / minor, as the template defines), what is wrong, and a proposed rewording or the question to ask.

## 3. Check the set

Apply "The set": completeness probes against the models (CRUD per entity, transitions per state, requirements per
actor, a `BR` per objective of the brief), conflicts and overlaps between requirements, units and terms used
consistently, redundancy. When stories exist, apply INVEST, Cohn's questions and the Gherkin rules to each story the
requirements trace to.

Done when every checklist item of `docs/ba/quality.md` has been applied to every requirement in scope and to the set,
and each failure is a finding in the report.

## 4. Validate against the objectives

Fill the validation table: each objective of the brief → its `BR` → the requirements covering it (trace `covered`).
An objective with no `BR`, or a `BR` uncovered, is a blocking finding; a `must` requirement serving no objective is a
major one.

## 5. Report

Write the report from the template, then tell the user in their language: counts by severity, the blocking findings
one line each, and the next step: `taiga-ba-specify` with this report to fix the findings (it treats the open
findings as its scope), or `taiga-ba-prioritize` when nothing blocking is left. A finding a stakeholder accepts as is
becomes `waived by SH-…` in the report only on the user's word.
