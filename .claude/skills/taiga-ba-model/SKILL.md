---
name: taiga-ba-model
description: "Business analysis models in Mermaid: context diagram, as-is and to-be process flows, use cases, domain/ER model, state machines, decision tables for business rules; finds gaps and inconsistencies and turns them into requirements or questions. Use when the user asks to draw or analyse a business process, workflow, data model, entity life cycle, use case or decision logic of a project."
allowed-tools: Bash(npx taigent validate *) Bash(npx taigent trace *) PowerShell(npx taigent validate *) PowerShell(npx taigent trace *)
---

# BA model

Model what the requirements describe, so gaps and contradictions show: one model per file in
`taiga/<slug>/analysis/models/<name>.md`. New rules, derived requirements, terms and questions go into the catalogue.
Files only.

## 0. Before you start

In the taigent root, read `docs/ba/workflow.md` (its Rules hold for every step), `docs/ba/templates/model.md` and
`docs/ba/techniques.md` §Analysis and modelling (which model answers which question, and its Mermaid diagram type).
Slug as the workflow says. Read `requirements.yaml`, `analysis/glossary.md`, the confirmed elicitation notes and the
existing models.

## 1. Choose the models

From the user's request, or from what the catalogue lacks:

- who and what is outside the solution → **context**;
- how work flows today / tomorrow → **process as-is / to-be** (swimlanes per actor);
- an actor's goal with alternatives → **use case**;
- the things the business keeps data about → **domain** (`erDiagram`);
- an entity with a life cycle (order, request, contract) → **state** (`stateDiagram-v2`);
- a rule with several conditions → **decision table**.

Done when each chosen model has a name and the question it answers.

## 2. Draw each model

Write the file from the template: kind, scope, sources, the requirements it supports, the Mermaid diagram, notes
(alternative and exception flows, responsibilities, volumes). Use only glossary terms; a new term goes into the
glossary with its source. Every element comes from a source (note line, stakeholder, document); an element you infer
is marked as such in the notes and gets a question.

## 3. Read the model for gaps

- **Process**: a step without an actor, a decision without every outcome, an exception with no handling, a hand-off
  with no data.
- **Domain**: an entity nobody creates, reads, updates or deletes; an attribute without definition; a relationship
  without cardinality.
- **State**: a state with no way out, a transition without trigger or guard, an event unhandled in some state.
- **Decision table**: a condition combination without an outcome, two rows contradicting.
- **Context**: an actor or system with no requirement, an interface with no data named.

Each gap becomes, in `requirements.yaml`: a `draft` requirement (`derives_from` its parent, `source` the model file)
when the sources already imply it, a `RULE-n` for a rule, or a `Q-n` with `ask` and `affects` when nobody has said.
Write each gap under "Gaps and questions" of the model with the id it became.

Run `npx taigent validate --project <slug>` alone in its shell call and fix every issue until it exits 0.

Done when every gap found is an id in the catalogue and validate exits 0.

## 4. Report

In the user's language: models written, gaps found and the ids they became, questions by stakeholder, terms added,
and the next step: `taiga-ba-elicit` for the questions, `taiga-ba-specify` to word the requirements.
