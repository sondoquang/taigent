---
name: taiga-ba-uat
description: "User acceptance testing and release: builds the UAT plan and cases from the Gherkin scenarios and business rules of a release's or sprint's stories, records the testers' results, turns failures into bug issues and gaps into change requests, records sign-off, drafts release notes, and after release evaluates the solution against the brief's KPIs. Use when preparing or running UAT, recording test results, signing off a release, writing release notes, or measuring results after go-live."
allowed-tools: Skill(taiga-plan-backlog) Bash(npx taigent validate *) Bash(npx taigent trace *) Bash(npx taigent snapshot *) PowerShell(npx taigent validate *) PowerShell(npx taigent trace *) PowerShell(npx taigent snapshot *) mcp__taiga__listMilestones mcp__taiga__getMilestone mcp__taiga__listUserStories mcp__taiga__getUserStory mcp__taiga__listIssues
---

# BA UAT

Prove a release does what the business asked, get it signed off, tell users what changed, and later check the value.
Branches: **plan** UAT, **record** results, **release** (sign-off and release notes), **evaluate** after go-live.
Writes `taiga/<slug>/analysis/uat/<release>.md`, `release-notes/<release>.md`, `evaluation/<period>.md`; bugs go into
`backlog.yaml` through `taiga-plan-backlog`. Never writes to Taiga; pass or fail is the testers' word, never inferred.

## 0. Before you start

In the taigent root, read `docs/ba/workflow.md` (its Rules hold for every step) and the templates `uat.md`,
`release-notes.md`, `evaluation.md` in `docs/ba/templates/`. Slug as the workflow says. Read `requirements.yaml`,
`analysis/brief.md` (who signs off; the objectives) and an existing `analysis/uat/<release>.md`. Taiga MCP tool names
are those of the `taiga` server (Claude Code: `mcp__taiga__listUserStories`); without them, run `taiga-setup`.

Release: the one the user names (a `release:` tag, `docs/taiga/conventions.md` §4.1) or a sprint. Branch from the
request: no UAT file yet → plan; results reported → record; "sign off", "release notes" → release; "after go-live",
"did it work" → evaluate.

## 1. Plan

1. Stories in scope: `listUserStories` filtered by the release tag, or the sprint's stories (`listMilestones`,
   `getMilestone`); keep their key (`src:` tag), ref, status. Run `npx taigent snapshot --project <slug>` and read the
   open stories' full descriptions in `taiga/<slug>/snapshot.json` (`getUserStory` for a closed one).
2. Requirements of each story: the `trace` of `requirements.yaml`.
3. Cases: one per Gherkin scenario of each story (Given / When / Then as steps, the Then as expected result), plus
   boundary and negative cases from the `RULE-n` and NFRs the story's requirements carry. Number them `UAT-1`, ….
4. Plan section: scope, testers, environment and data, entry and exit criteria, schedule.

Done when every story in scope has at least one case and every case names its story and requirement.

## 2. Record results

Write each result the user reports (pass, fail, blocked, not run; tester, date) into the cases table. For each fail:

- the solution misses what the story asked → a **bug**: use the `taiga-plan-backlog` skill to add an issue (type
  Bug; steps to reproduce from the case; expected and actual), and write its key in the Defects table;
- the solution does what was asked but the business needs something else → a **gap**: a change request through
  `taiga-ba-change-request`.

Done when every reported result is in the table and every fail is a bug key or a CR id.

## 3. Release

1. **Sign-off**: show the summary (cases by result, open defects by severity) and ask whether the business owner
   signed off. Record only what the user states: the Sign-off section and one `decisions` entry (`gate: signoff`,
   `by`, `on`, `affects` the requirement ids of the release).
2. **Release notes**: from the stories of the release Done on Taiga that passed UAT, in users' words: New, Changed
   (with the CRs), Fixed (the bugs), Known issues (open defects accepted at sign-off), notes for support.

## 4. Evaluate

After go-live, for each objective of `brief.md`: the measured KPI, with its data source and how it was computed (the
user supplies the data; a measure not available says why), against baseline and target; limitations in the solution
and in the organisation; recommended actions. Write `evaluation/<period>.md`. The sponsor decides the actions: a new
initiative → `taiga-ba-discover`, a change → `taiga-ba-change-request`.

## 5. Report

In the user's language: the branch done, counts (cases, results, defects, CRs), the sign-off decision or who it
awaits, the files written, and the next step.
