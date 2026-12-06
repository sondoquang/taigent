---
name: taiga-plan-sprint
description: "Sprint planning for a Scrum project on Taiga: proposes the next sprint's name, dates and stories from the ready backlog and past velocity, then creates the sprint and puts the stories the team chose into it, after a dry run you confirm. Use to plan, create or fill a sprint, or to move stories into a sprint."
disable-model-invocation: true
allowed-tools: Bash(npx taigent report *) Bash(npx taigent sprint *) PowerShell(npx taigent report *) PowerShell(npx taigent sprint *)
---

# Taiga plan sprint

Prepare Sprint Planning and record its outcome on Taiga, in five moves: **read**, **propose**, **decide**, **dry run**, **write**. The team decides the sprint: its Sprint Goal, its days and the stories the Developers take. The agent proposes with reasons, and `taigent sprint` makes every write, only after the user confirms the dry run. Manifests never hold sprints (`docs/taiga/conventions.md` §6).

## 0. Check the setup

Run every command from the **project root**, the directory holding the manifests root `taiga/`. `npx taigent` runs the taigent the project pins, else the global one (`npm i -g taigent`); when npx cannot run taigent at all, stop and run the `taiga-setup` skill. The **taigent root**, holding the docs cited below, is the project root when its `package.json` has `taigent` as `name` (the taigent repository), else `node_modules/taigent/` when the project installs taigent, else the global install (the `taigent` folder in the directory `npm root -g` prints). Read `docs/cli.md` §Sprint and §Report there.

Run each `npx taigent …` command exactly as written, alone in its own shell call, and branch on its exit code (all codes: `docs/cli.md` §Exit codes). Exit 2 saying `not logged in`, or exit 5 naming a refused or expired login: show it and name `taiga-setup` as the fix.

## 1. Pick the project

The slug the user named. With exactly one directory under `taiga/`, use it; otherwise ask. Sprints belong to Scrum projects: when `taiga/<slug>/project.yaml` has `template: kanban`, say that a Kanban project pulls work by board order instead of sprints, and stop. Without `project.yaml`, the sprints `taigent sprint list` shows settle it; a project with none yet is Scrum only when the user says so.

## 2. Read where the project stands

Run `npx taigent sprint list --project <slug> --json`, then `npx taigent report --project <slug> --json`. From them take:

- **Sprints**: each one's name, days, whether it is closed, its stories (`sprint list`), and its points done of total (`report`).
- **Velocity**: the mean of the points done in the last closed sprints, up to three, naming the sprints used. No closed sprint, or no points on them: there is no velocity; say so and let the team forecast by story count.
- **Candidates**: the open stories of `report`'s `outsideSprints`, in Taiga's order (the backlog order), with status, points and the block flag.
- **Readiness**: a story is ready when its status is `Ready` (§7 of the conventions) or the team's readiness vote says so: the Readiness lines of the latest `taiga/<slug>/analysis/refinement/<date>.md` and a `decisions` entry with `gate: ready` in `taiga/<slug>/requirements.yaml`, when the project has them (`taiga-ba-refine`).

Done when every candidate has its status, points, block flag and readiness, and the velocity is known or known to be missing.

## 3. Propose

1. **The sprint.** An existing sprint the user named that has not started: fill it, and skip the create. Otherwise a new one: its name follows the project's pattern (`Sprint 3` after `Sprint 2`); it starts the day after the latest sprint finishes and lasts as long as that sprint did. With no sprint before, ask the days.
2. **The stories.** Take the ready, unblocked candidates top-down until their points reach the velocity. Mark each story the team carries over from an earlier sprint when the user names one: `sprint add` moves it.
3. **The table.** `# | Story | Status | Points | Ready | Blocked | Proposed`, every candidate in backlog order, each unproposed one with its reason (not ready, blocked, no points, over the velocity). Under it: the velocity and the sprints it came from, the proposed points total, and the stories with no points (the team estimates them before taking them).

Then ask the user for the team's decision: the Sprint Goal, the sprint's name and days, and the refs of the stories taken. End your turn.

Done when the user has stated the name, the days and the refs. The Sprint Goal is the team's; `taigent` writes no goal to Taiga, so it lives in the report of step 6.

## 4. Dry run

- **New sprint**: run `npx taigent sprint create --project <slug> --name "<name>" --from <YYYY-MM-DD> --to <YYYY-MM-DD> --dry-run`.
  - **Exit 3**: it would be created. Continue below.
  - **Exit 0**: a sprint with that name and those days already exists; treat it as an existing sprint (next bullet).
  - **Exit 2**: a sprint with that name has other days, or `--from` is after `--to`. Show the message and return to step 3; an existing sprint is never changed.
- **Existing sprint**: run `npx taigent sprint add --project <slug> --name "<name>" <ref> <ref> … --dry-run`.
  - **Exit 3**: there are stories to put in. Continue below.
  - **Exit 0**: every story is already in that sprint. Say so and stop.
  - **Exit 2**: an unknown sprint name, or a ref that is no user story of the project. Show the message and return to step 3.

Show the output exactly as printed. For a new sprint, `sprint add` cannot run before the sprint exists, so add the list of stories it will receive, each with the sprint it is in now (from `sprint list`): those `~` moves take a story out of another sprint.

Then ask: "Create sprint `<name>` (<from> – <to>) in `<slug>` and put #… into it?" (or, for an existing sprint, "Put #… into sprint `<name>`?") and end your turn. Go on only when the user explicitly confirms this dry run; any other reply ends the skill with Taiga untouched.

## 5. Write

After the confirmation:

1. **New sprint**: run the `sprint create … --dry-run` of step 4 again; when its output differs from the confirmed one, show it and return to step 4. Then run it with `--yes` in place of `--dry-run`. Done when it exits 0.
2. Run `npx taigent sprint add --project <slug> --name "<name>" <ref> … --dry-run`. Its operations must be exactly the confirmed stories, moved from the sprints shown. Anything else (a story someone moved meanwhile, a ref that changed): show it and ask again.
3. Run the same `sprint add` with `--yes` in place of `--dry-run`. Done when it exits 0.

- **Exit 5, conflict naming `#<ref>`**: someone edited that story on Taiga meanwhile; it was not moved. Show the message and return to item 2: a re-run leaves the stories already in the sprint unchanged.
- **Other exit 5**: show the message and stop.

## 6. Report

In the user's language: the sprint (name, days, created or existing), its Sprint Goal, its stories with points and the total against the velocity, and the candidates left in the backlog with why.

Next steps: each Developer takes a story into their coding session with `taiga-ticket-context` (its description, criteria, tasks and comments, read from Taiga) and works it with the engineering skill they choose; the tasks they find reach Taiga through `taiga-plan-backlog`, then review and `taiga-apply-backlog`. Progress during the sprint: `taiga-my-tickets` and `taiga-status-report`.

This skill reaches Taiga only through `npx taigent`, and writes only through `npx taigent sprint create --yes` and `npx taigent sprint add --yes` after the user's confirmation (`docs/taiga/conventions.md` §10).
