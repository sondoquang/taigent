---
name: taiga-ba-to-backlog
description: "Hands approved requirements over to the Taiga backlog: builds the story map and release slices, plans epics, user stories (Gherkin scenarios from the acceptance examples) and tasks through taiga-plan-backlog, writes each requirement's trace to its backlog keys, and checks coverage with taigent trace. Files only. Use when turning approved requirements, an SRS or a story map into Taiga epics and user stories, or when the trace between requirements and backlog items must be filled in."
allowed-tools: Skill(taiga-plan-backlog) Bash(npx taigent validate *) Bash(npx taigent trace *) Bash(npx taigent preview *) Bash(npx taigent plan *) Bash(npx taigent snapshot *) Bash(npx taigent adopt *) Bash(npx taigent pull *) PowerShell(npx taigent validate *) PowerShell(npx taigent trace *) PowerShell(npx taigent preview *) PowerShell(npx taigent plan *) PowerShell(npx taigent snapshot *) PowerShell(npx taigent adopt *) PowerShell(npx taigent pull *)
---

# BA to backlog

From the approved catalogue to `taiga/<slug>/backlog.yaml`, with every requirement traced to the backlog items that
realise it. Writes `analysis/story-map.md`, `backlog.yaml` (through `taiga-plan-backlog`) and the `trace` of
`requirements.yaml`. It never applies to Taiga: review and apply follow, by the people who own them.

## 0. Before you start

In the taigent root, read `docs/ba/workflow.md` (its Rules hold for every step), `docs/ba/templates/story-map.md`,
`docs/ba/quality.md` §User stories and §Acceptance scenarios, and `docs/taiga/conventions.md` §5–§6 (keys, the user
story format). Slug as the workflow says. Read `requirements.yaml`, `analysis/srs.md` and the models.

Scope: the `approved` requirements (or the ids the user names). A `draft` or `proposed` requirement the user wants
planned anyway: plan it, and name it in the report (trace lists it as planned before approval).

## 1. Map the stories

Write `analysis/story-map.md`: the backbone (the users' activities in order, from the to-be process model), under
each activity the stories that realise the requirements in scope, most important first, and horizontal release slices
(the first a walking skeleton). One story per user-visible behaviour: vertical slices, INVEST; a requirement too big
for a Sprint splits by workflow step, rule, data variation or happy / unhappy path (`docs/ba/techniques.md`). A
backbone activity without a story, or a requirement in scope without one, goes under Gaps.

Done when every requirement in scope sits under at least one story or under Gaps with the reason.

## 2. Plan the backlog

Use the `taiga-plan-backlog` skill, with the story map and the requirements in scope as its spec and this slug; follow
every step of it. On top of it:

- one epic per backbone activity or capability, unless the backlog already has one that fits;
- each story's scenarios built from the acceptance examples of its requirements (one scenario per example; real
  values), its `spec:` linking `analysis/srs.md#<id>` of the main requirement;
- a comment `# FR-1` (or `# FR-1, RULE-2`) on the line above each story built from those requirements;
- NFRs that hold for every story stay requirements (and the Definition of Done); an NFR with its own work gets a story
  or task.

Done when taiga-plan-backlog has finished with `npx taigent validate --project <slug>` exit 0.

## 3. Write the trace

For each requirement in scope, set `trace` in `requirements.yaml` to the keys of the stories (or tasks, or issues)
that realise it, from the `# id` comments; keep keys already there. Run, each alone in its shell call,
`npx taigent validate --project <slug>` (fix until exit 0) and `npx taigent trace --project <slug>`.

Done when trace lists no uncovered `approved` requirement of priority `must` or `should`, and every story without a
requirement and every requirement planned before approval is either fixed or named in your report with the reason.

## 4. Report

In the user's language: one line with counts (epics, stories, tasks; requirements covered / in scope); a table Key /
Story / Epic / Requirements / Release; the gaps of the story map; trace leftovers; then the next steps: the BA or PO
reviews the backlog with `taiga-review-backlog` (it shows `npx taigent preview`), then `taiga-apply-backlog` writes
to Taiga after an explicit yes; `taiga-bootstrap-project` first when the project is not on Taiga yet.
