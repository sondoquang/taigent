---
name: taiga-ba-refine
description: "Backlog refinement preparation: for the next Sprint's or the next board items' user stories, builds Example Maps (rules, examples, questions), checks INVEST and the team's Definition of Ready, proposes splits and scenario edits, and records the team's readiness vote. Use before Sprint Planning or a refinement meeting, or when asked whether stories are ready, to split a story, or to clarify a story's acceptance criteria."
allowed-tools: Skill(taiga-plan-backlog) Bash(npx taigent validate *) Bash(npx taigent trace *) Bash(npx taigent snapshot *) Bash(npx taigent preview *) PowerShell(npx taigent validate *) PowerShell(npx taigent trace *) PowerShell(npx taigent snapshot *) PowerShell(npx taigent preview *) mcp__taiga__listMilestones mcp__taiga__getMilestone mcp__taiga__listUserStories mcp__taiga__getUserStory mcp__taiga__listComments
---

# BA refine

Get the next stories ready to build: one Example Map per story, INVEST and the Definition of Ready checked, splits
and scenario changes proposed. Writes `taiga/<slug>/analysis/refinement/<YYYY-MM-DD>.md`; story changes go into
`backlog.yaml` through `taiga-plan-backlog` after the user agrees. Never writes to Taiga.

## 0. Before you start

In the taigent root, read `docs/ba/workflow.md` (its Rules hold for every step), `docs/ba/templates/refinement.md`,
`docs/ba/quality.md` §User stories, §Definition of Ready, §Acceptance scenarios and `docs/ba/techniques.md` §Delivery.
Slug as the workflow says. Read `requirements.yaml` and `analysis/brief.md` (cadence, the team's Definition of Ready;
the default of quality.md when it names none).

Taiga MCP tool names below are those of the `taiga` server; your agent prefixes them (Claude Code:
`mcp__taiga__listMilestones`). Without them, run `taiga-setup`.

## 1. Pick the stories

The stories the user names; otherwise:

- **Scrum**: the stories of the next sprint (`listMilestones`, the first not yet started; `getMilestone` for its
  stories), else the top of the backlog not in a sprint;
- **Kanban**: the stories in the column before the started state (status Ready or New, by board order).

Run `npx taigent snapshot --project <slug>` alone in its shell call and read each story's full description and status
from `taiga/<slug>/snapshot.json` (`getUserStory` and `listComments` for one it lacks, and for the comments). Map each
story to its requirements: the `trace` of `requirements.yaml` by its `key`. Agree the list with the user (5–10 stories
fit one session).

Done when each story to refine has its description, scenarios, comments and requirements in hand.

## 2. Map each story

For each story, in the refinement file:

1. **Rules**: the business rules and acceptance rules it must obey (from its requirements, `RULE-n`, scenarios).
2. **Examples** under each rule: concrete cases with real values, the existing scenarios first, then the missing ones
   (boundaries, unhappy paths, permissions).
3. **Questions**: every example whose outcome nobody has stated; each a `Q-n` in `requirements.yaml` with `ask` and
   `affects`.
4. **New stories**: what does not belong (another goal, a later release).
5. **INVEST** and each **Definition of Ready** criterion: ✓ or ✗ with why. Many rules → propose a split
   (`docs/ba/techniques.md`, story splitting); unestimable → a spike.
6. **Proposed changes**: scenarios to add or reword (one Given set, one When, one Then each), splits, an estimate
   needed from the team.

Run `npx taigent validate --project <slug>` alone in its shell call after adding questions; fix until it exits 0.

Done when every story has its map, INVEST and DoR verdicts, and every unknown outcome is a question.

## 3. Apply the changes the user accepts

Show the proposed changes per story; for the ones the user accepts, use the `taiga-plan-backlog` skill with them as
its spec (story keys named), and add new requirement ids to `trace` when a split creates stories. Taiga changes
follow through `taiga-review-backlog` and `taiga-apply-backlog`.

## 4. Gate: ready

After the session, the user reports the team's vote per story. Record it: the story's Readiness line in the file and
one `decisions` entry (`gate: ready`, `by` the Product Owner, `affects` the requirement ids of the ready stories). Do
not record a vote nobody reported.

## 5. Report

In the user's language: per story ready / not ready and why; questions to chase by stakeholder; changes sent to
`taiga-plan-backlog`; stories split. Next step: Sprint Planning (Scrum) or pulling into the started column (Kanban).
