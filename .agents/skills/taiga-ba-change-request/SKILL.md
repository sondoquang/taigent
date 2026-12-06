---
name: taiga-ba-change-request
description: "Change request handling: records a requested change to requirements as CR-n, analyses its impact through the requirements trace and the state of the affected stories on Taiga (in progress, done, in which sprint), lays out options with a recommendation, and records the stakeholder's decision before the backlog is changed. Use when a stakeholder asks to add, change or drop a requirement or feature after analysis or during delivery, or asks what a change would impact."
allowed-tools: Skill(taiga-plan-backlog) Bash(npx taigent validate *) Bash(npx taigent trace *) Bash(npx taigent snapshot *) PowerShell(npx taigent validate *) PowerShell(npx taigent trace *) PowerShell(npx taigent snapshot *) mcp__taiga__listMilestones mcp__taiga__getMilestone mcp__taiga__getUserStory mcp__taiga__listUserStories
---

# BA change request

A change to agreed requirements, assessed before anyone builds it. Writes the `changes` entry `CR-n` and
`analysis/changes/CR-<n>.md`; after the decision, the requirements and the backlog follow through `taiga-ba-specify`
and `taiga-plan-backlog`. Never writes to Taiga.

## 0. Before you start

In the taigent root, read `docs/ba/workflow.md` (its Rules hold for every step) and `docs/ba/templates/change.md`.
Slug as the workflow says. Read `requirements.yaml` and `analysis/brief.md` (who decides the `change` gate; Scrum:
the Product Owner, nothing that endangers the Sprint Goal; linear: the change board). Taiga MCP tool names are those
of the `taiga` server (Claude Code: `mcp__taiga__getUserStory`); without them, run `taiga-setup`.

## 1. Record the request

Add a `changes` entry: the next `CR-n`, `summary` in the requester's words, `requested_by`, `affects` the requirement
ids it touches (a brand-new need affects the `BR` it serves; add the new requirement as `draft`, `source` the
request), `status: proposed`. A request that only asks a question is a `Q-n` instead. Run
`npx taigent validate --project <slug>` alone in its shell call; fix until it exits 0.

## 2. Analyse the impact

1. Run `npx taigent trace --project <slug> --json`; its `pendingChanges` entry for this CR lists the impacted
   requirements (the affected ones and every one derived from them) and the backlog items they trace to, with Taiga
   refs.
2. Run `npx taigent snapshot --project <slug>`; for each impacted item read its status in
   `taiga/<slug>/snapshot.json` (a closed story is absent there: `getUserStory` by ref), and its sprint (`listMilestones`,
   `getMilestone`). Work in progress or done means rework; an item in the running sprint touches the Sprint Goal.
3. Name what the trace cannot see: impacted requirements without `trace`, hand-made Taiga items (`key: null` in the
   snapshot) on the same subject, models and documents (`srs.md`, models, UAT cases) that mention the requirements.
4. Effort, schedule and risk: the team's estimate when given, else your rough size marked as a guess; the release or
   sprint it moves; risks added or removed.

Write `analysis/changes/CR-<n>.md` from the template: request, impact tables, untraced areas, options (accept now,
defer, reject) with effect, cost and risk, and your recommendation; copy the impact in one line into the CR's
`impact` field.

Done when every impacted requirement and backlog item is listed with its Taiga state, or named as untraced, and a
recommendation is given.

## 3. Decide

Show the user the options and the recommendation, and ask what the decider decided. Record only what the user states:
`status` approved / rejected (`decided_by`), and one `decisions` entry (`gate: change`, `by`, `on`, `affects` the CR
and requirement ids). No decision yet: stop here; the CR stays `proposed` (`taiga-ba-daily` lists it).

## 4. Carry an approved change

1. Requirements: edit, add or reject the affected ones (use `taiga-ba-specify` for the wording), keeping ids.
2. Backlog: use the `taiga-plan-backlog` skill with the change as its spec; new keys go into `trace`.
3. Validate, then `npx taigent trace --project <slug>`: the new requirements covered.
4. The CR becomes `implemented` once the backlog change is applied to Taiga (`taiga-apply-backlog`); tell the user to
   come back for that, or set it now when they confirm it was applied.

## 5. Report

In the user's language: the CR, its impact in a few lines, the decision (or that it awaits one, and from whom), the
files and backlog items changed, next steps (`taiga-review-backlog`, `taiga-apply-backlog`).
