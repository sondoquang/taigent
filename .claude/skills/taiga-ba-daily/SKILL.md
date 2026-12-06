---
name: taiga-ba-daily
description: "A Business Analyst's daily agenda for one project: the next workflow step whose artifact or gate is missing, open questions to chase by stakeholder, change requests awaiting a decision, requirements coverage gaps and quality findings, backlog items awaiting review or pending clarification, requirement changes on Taiga, and the BA's own tickets. Read-only. Use when a BA asks what to do today, what is pending or blocked in the analysis, or what the next analysis step is."
allowed-tools: Bash(npx taigent validate *) Bash(npx taigent trace *) Bash(npx taigent metrics *) Bash(npx taigent tickets *) PowerShell(npx taigent validate *) PowerShell(npx taigent trace *) PowerShell(npx taigent metrics *) PowerShell(npx taigent tickets *)
---

# BA daily

One page: what the BA should do today on one project, and why. Reads files and Taiga; writes nothing.

## 0. Before you start

In the taigent root, read `docs/ba/workflow.md` (the flow, the gates, the artifacts). Slug as the workflow says.
Today is the local date.

## 1. Read the state

Run each command alone in its shell call, from the project root:

1. `npx taigent validate --project <slug>`: exit 4 → the first agenda item is fixing those issues (name them).
2. `npx taigent trace --project <slug> --json` (needs `requirements.yaml`; without it the next step is
   `taiga-ba-discover`).
3. `npx taigent metrics --project <slug> --json`: read `businessAnalyst`: items awaiting review, pending
   clarification, requirement changes of the current period. Exit 2 or 5: Taiga cannot be read; go on without it and
   say so.
4. `npx taigent tickets --from <today> --to <today> --project <slug> --json`: the BA's own tickets due or planned
   today.

Read `requirements.yaml` (questions, changes, decisions) and list `taiga/<slug>/analysis/`.

## 2. Find the next workflow step

Walk the table of `docs/ba/workflow.md` in order and stop at the first phase whose output or gate is missing:

| Missing | Next step |
|---|---|
| `analysis/brief.md`, or no `scope` / `governance` decision | `taiga-ba-discover` |
| no elicitation file, or notes not confirmed (`elicitation` decision) | `taiga-ba-elicit` |
| `draft` requirements, or active `FR`/`NFR`/`RULE` without acceptance | `taiga-ba-specify` |
| no verification report since the last requirement change | `taiga-ba-check-requirements` |
| `proposed` requirements, no `baseline` decision | `taiga-ba-prioritize` |
| `approved` requirements uncovered | `taiga-ba-to-backlog` |
| stories of the next sprint without a `ready` decision | `taiga-ba-refine` |
| a release in UAT without `signoff` | `taiga-ba-uat` |

Done when you have named the next step and the evidence for it.

## 3. Write the agenda

In the user's language, most urgent first:

1. **Blocking**: validate issues; change requests `proposed` (each with who decides); blocking questions (open `Q-n`
   affecting an `approved` or `must` requirement).
2. **Chase today**: open questions grouped by the stakeholder in `ask` (one message per stakeholder, listing the
   questions), oldest first.
3. **Review**: items awaiting review and pending clarification (metrics), with keys; requirement changes on Taiga
   since stories reached Ready (refs): each may need a CR or a requirement update.
4. **Gaps**: uncovered requirements by priority, stories without a requirement, requirements planned before approval,
   quality findings by rule (counts, plus the `must` ones by id).
5. **Next workflow step** with its evidence.
6. **Your tickets today** (from `tickets`).

End with one line: the single most valuable thing to do first. Done when every open question, pending change request,
awaiting-review item and trace gap appears in one of the sections, or the section says none.
