# <Project> — Requirements specification

> Rendered by `taiga-ba-specify` from `requirements.yaml`, `brief.md`, `glossary.md` and `models/`. The catalogue is
> the source of truth: change requirements there, then render this page again. Each requirement keeps its id as an
> anchor (`srs.md#fr-1`) so stories can link to it in `spec:`.

- **Version**: baseline id or date, and the decision that approved it (`D-n`).
- **Status**: draft | proposed | approved.

## 1. Introduction

Purpose, scope (from `brief.md` §4), audience, definitions (link `glossary.md`), references.

## 2. Business context

Problem, objectives and KPIs (from `brief.md`), stakeholders and their concerns, the context model.

## 3. Business requirements

### BR-1 <short title>

<statement> — Priority: must · Status: approved (SH-PO) · Source: SH-PO

## 4. Stakeholder and functional requirements

Grouped by capability or by the process step they serve (link the model).

### FR-1 <short title>

- **Statement**: …
- **Rationale**: …
- **Acceptance**: …
- **Priority / status**: must · approved (SH-PO)
- **Derives from**: BR-1 · **Depends on**: — · **Source**: SH-PO, elicitation/2026-12-01-kickoff.md#L14
- **Backlog**: AUTH-LOGIN (#42 on Taiga)

## 5. Business rules

| Id | Rule | Source |
|---|---|---|

## 6. Non-functional requirements

By ISO 25010 characteristic; each with measure, target and condition.

## 7. Constraints and transition requirements

`CON-n` (technology, legal, organisational) and `TR-n` (data migration, training, cut-over).

## 8. Models

Links to `models/*.md`.

## 9. Open questions

The open `Q-n` of the catalogue, with whom to ask.

## 10. Traceability

The matrix of `npx taigent trace --project <slug>`: requirement → backlog items → Taiga refs.
