# <Project> — Brief

> Written by `taiga-ba-discover`. Every fact cites its source in brackets: a stakeholder id (`SH-PO`), an elicitation
> note (`elicitation/2026-12-01-kickoff.md#L12`) or a document. Unknowns are questions (`Q-n` in requirements.yaml).

## 1. Problem or opportunity

What hurts today, for whom, how often, at what cost. One paragraph, no solution in it.

## 2. Current state

How the work is done now: actors, steps, systems, volumes, known pain points. Link the as-is model when there is one
(`models/<name>.md`).

## 3. Objectives and measures

| Objective | KPI | Baseline | Target | By | Business requirement |
|---|---|---|---|---|---|
| Members reorder without calling the shop | share of reorders made online | 0 % | 60 % | 2027-06-30 | BR-1 |

## 4. Scope

- **In**: capabilities, user groups, channels, regions.
- **Out**: what is explicitly not done (keeps the scope from creeping).
- **Assumptions**: what is taken as true without proof, each with an owner who confirms it.
- **Constraints**: budget, deadline, technology, regulation (also `CON-n`).

## 5. Risks

| Risk | Likelihood | Impact | Response | Owner |
|---|---|---|---|---|

## 6. Stakeholders

The list lives in `requirements.yaml` (`stakeholders`). Here: the power / interest map and who is managed how.

| Stakeholder | Influence | Interest | Engagement (manage closely / keep satisfied / keep informed / monitor) |
|---|---|---|---|

## 7. Governance

Who decides at each gate of `docs/ba/workflow.md`, recorded as `decisions` (`D-n`) when they decide.

| Gate | Decides | Consulted | Informed |
|---|---|---|---|
| scope | | | |
| governance | | | |
| elicitation | session participants | | |
| baseline | | | |
| ready | team + Product Owner | | |
| change | | | |
| signoff | | | |

## 8. BA approach

- **Cadence**: Scrum (Sprint length), Kanban (start / finish points, WIP limits) or linear.
- **Work products**: which artifacts of `docs/ba/workflow.md` this project keeps, and their level of detail.
- **Prioritisation scheme**: MoSCoW boundaries (Must ≤ ~60 % of effort), or another scheme, agreed now.
- **Definition of Ready** (team agreement) and **Definition of Done**.
- **Communication**: who gets what, how often (status, review, demo).
