---
name: taiga-ba-discover
description: "Business analysis kick-off for a project: problem, current state, objectives with KPIs, scope in/out, risks, stakeholders, governance and BA approach into analysis/brief.md and requirements.yaml. Use when starting analysis of a new project or initiative, writing a project brief or vision, identifying stakeholders, or when the goal or scope of a project changes."
allowed-tools: Bash(npx taigent validate *) Bash(npx taigent trace *) PowerShell(npx taigent validate *) PowerShell(npx taigent trace *) mcp__taiga__listProjects
---

# BA discover

Start the analysis of a project: why it exists, what success is measured by, what is in and out, who has a stake and
who decides. Writes `taiga/<slug>/analysis/brief.md`, `analysis/glossary.md` and the `stakeholders` and business
requirements (`BR-n`) of `taiga/<slug>/requirements.yaml`. Files only.

## 0. Before you start

In the taigent root, read `docs/ba/workflow.md` (its Rules hold for every step below) and the templates
`docs/ba/templates/brief.md`, `glossary.md` and `requirements.yaml`; `docs/ba/techniques.md` §Initiation lists the
techniques. Slug: the project the user named; with exactly one directory under `taiga/`, that one; otherwise ask. A
new slug follows `docs/taiga/conventions.md` §2; check with `listProjects` whether the project is on Taiga yet.

## 1. Gather the sources

Read everything the user gives: request, brief, emails, meeting notes, contracts, existing specs, screenshots. List
each source with a short name you will cite. When there are none beyond a one-line request, say so: the brief will be
mostly questions.

Done when every source is read and named.

## 2. Draft the brief

Fill `analysis/brief.md` from the template, citing a source for every fact:

1. **Problem** without a solution in it; ask "why" until you reach the business pain (root cause analysis).
2. **Current state**: actors, steps, systems, volumes, pain points.
3. **Objectives**: each one measurable, with KPI, baseline, target and date. An objective without a number gets a
   question for the sponsor, not an invented target.
4. **Scope**: In, Out (at least the obvious temptations), assumptions with owners, constraints.
5. **Risks** with likelihood, impact, response and owner.
6. **Stakeholders**: everyone affected or deciding, indirect ones included (support, operations, compliance); a
   persona where individuals are unknown. Influence and interest for the power / interest map.
7. **Governance**: who decides each gate of the workflow (scope, governance, elicitation, baseline, ready, change,
   signoff).
8. **BA approach**: cadence (Scrum, Kanban, linear: ask when unknown), work products and their detail, prioritisation
   scheme, Definition of Ready and Done (team agreements: propose the defaults of `docs/ba/quality.md`, marked as
   proposals), communication.

Seed `analysis/glossary.md` with every domain term the sources use, with the meaning they give it.

Done when every section is filled or holds named questions, and every objective has a KPI and target or a question.

## 3. Write the catalogue

In `requirements.yaml` (create it from the template, or patch it in place, keeping every id):

- one `stakeholders` entry per stakeholder: `SH-<NAME>`, name, role, influence, interest; nothing personal beyond that;
- one `BR-n` per objective, `status: draft`, `source` citing where it came from, `rationale` naming the objective;
- one `CON-n` per hard constraint;
- one `Q-n` per open point, with `ask` naming the stakeholder who can answer.

Run `npx taigent validate --project <slug>` alone in its shell call; fix every issue it lists (`file: path: message
[rule]`) until it exits 0.

## 4. Gates: scope and governance

Show the user the brief's objectives, scope and governance table, and ask whether the sponsor (or the person the brief
names) has approved them. Record only what the user says was decided: a `decisions` entry per gate passed (`gate:
scope` or `governance`, `decision`, `by` the deciding stakeholder, `on` the day, `affects` the `BR` ids), and for an
approved business requirement `status: approved` with `approved_by`. Without a decision, leave the gates open and the
`BR` in `draft` or `proposed`. Validate again.

## 5. Report

Tell the user, in their language: files written; objectives without KPI; open questions grouped by stakeholder; gates
passed or still open; next step: `taiga-ba-elicit` to plan the first sessions with the stakeholders, or
`taiga-upload-docs` to publish the brief on the Taiga wiki.
