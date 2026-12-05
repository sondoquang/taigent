---
name: taiga-my-tickets
description: "Your Taiga tickets (user stories assigned to you) in a period, with progress, due status, effort, the plan by day, warnings and the re-plan, plus your sprint work (stories and tasks, and who does the other tasks) in projects run in sprints. Use for my tickets, my plan or my work in a given period, in one project or a group of projects named by a word (vigo)."
allowed-tools: Bash(npx taigent tickets *) PowerShell(npx taigent tickets *)
---

# My tickets

Report the **Period's tickets** (`GLOSSARY.md`) of the user the `taigent` CLI logs in as: every **Planned ticket** (`Ready`, `In progress`, `Ready for test`) plus the ones that moved to `Done` or were finished during the period, each with its progress group, **Due status** and **Effort**, then the **Plan** of their **Remaining work** by **Working day**, its warnings and the **Re-plan** of the tickets **At risk**, and the **Sprint work** of the projects run in sprints: the sprint, the stories the user takes part in, every task of them and who does it. A **Ticket** is a user story; tasks and issues are not tickets. The read-only `npx taigent tickets` computes everything; this skill only lays its JSON out (`docs/cli.md` §Tickets holds the contract, in the taigent root that `taiga-setup` names).

It works from any directory: `npx taigent` runs the taigent the project pins, else the global one (`npm i -g taigent`), and uses the user's stored login (`taigent login`), or `TAIGA_*` variables, on its own.

## 1. Pick the period

Turn the period into a first and a last day, `YYYY-MM-DD`, in the machine's local time zone:

- No period named: the current week, Monday to Sunday, future days included.
- "Last week", "October", "from 26/10 to 1/11": those days, both included.
- Words that admit two readings ("last week" said on a Sunday): take the more recent one, and name the other in the report header.

Done when you have both days and, where the words were ambiguous, the reading you set aside.

## 2. Run `taigent tickets`

Pick the projects from the user's words:

- A project slug (`vigo-kms`): `--project <slug>`.
- A word naming a project or a group of projects ("cho vigo", "dự án KMS", "the gateway"): `--project-name <word>`, which keeps every project whose name contains it, in any case. Only those projects: never add another project to the report.
- No project named: neither; every project counts.

Run `npx taigent tickets --from <first day> --to <last day> [--project <slug> | --project-name <word>] --json`, alone in its own shell call. Exit 2 or 5: show the error and stop; for `not logged in`, an expired stored login or a refused login, name `taiga-setup` as the fix, and also when npx cannot run taigent at all. Exit 2 with `error.kind` `project`: no project's name contains the word; say so and ask which project the user means.

Done when you hold its JSON.

## 3. Report

Build the report from the JSON alone: every count, sum, due status, plan hour and order comes from it as printed, and fields it lacks stay out. Write it in the user's language (headings and labels included; progress groups and due status names stay as printed). Dates as `DD/MM`, times in local time. A ticket reads `#<ref>` within its project's section and `<project slug>#<ref>` elsewhere. Hours come from points or from the custom fields "Spent Time" and "Estimate", the story's own or else the sum of its tasks' (`docs/cli.md` §Tickets): an effort with `effortSource` `points` or `estimate` reads `<effort>h*`, one with `spentSource` `tasks` reads `<effort>h†`, a null one `—`.

1. **Header**: `# <tickets of> <user.username> — <period>` (e.g. `Tuần 16/11 – 22/11/2026`), then one line: the days (Monday–Sunday for a week), today (`today`), local time, and when it was made (`generatedAt`); then the scope: `project`, or the projects whose name contains `projectName`, or every project. The user asked about someone else: say the report covers `user.username` only. The reading set aside in step 1, when there was one.
2. **Summary**, four bullets from `summary`:
   - tickets in total, and their count per progress group (`byProgress`, groups with 0 left out).
   - finished (`finished.total`) with their count per due status, plus `finished.withoutFinishingDay` when not 0; not finished (`notFinished.total`) with their count per due status (statuses with 0 left out).
   - effort hours (`effort.hours`), split into Spent Time (`effort.spent`: hours, tickets), estimated from points (`effort.points`: hours, tickets) and estimated from the Estimate field (`effort.estimate`: hours, tickets), sources with 0 tickets left out.
   - tickets per project, in the order of `summary.projects`; then, when `sprints` is not empty, the sprints of the period (`<project name> <sprint name>`).
3. **Finished by day**: a table `Day | Finished | Effort`, one row per entry of `days`, zero days included.
4. **Plan by day**: one line `Plan from <plan.start>, 8h per working day`, then a table `Day | Hours | Tickets` with one row per entry of `plan.days`: its date with the weekday, `hours`, and its entries as `<ticket> <hours>h` in their order. `plan.days` empty: say there is no remaining work to plan, in one line.
5. **By project**: one `### <project name> (<count>)` per entry of `summary.projects`, in that order, then a table `# | Ticket | Progress | Due status | Assignees | Due | Finished | Effort | Remaining | Start by | Planned finish` with that project's tickets in the order of `tickets`: `#ref`, subject, `progress`, due status (`—` when null), assignees joined with `, `, `dueDate`, local `finishedAt` (`—` when null), effort, `remainingWork` as hours, `latestStartDay`, `plannedFinishDay` with ⚠ when `atRisk` (`—` for each null). A ticket whose `sprint` is the `id` of an entry of `sprints` stays out of the table, as its story is in Sprint work: say how many in one line under the heading (`3 in Sprint work below`), and leave the table out when none is left.
6. **Sprint work** (only when `sprints` is not empty), in the order of `sprints`: `### <project name> — <name> (<start> – <finish>)`, with `(closed)` when `closed`; one line of progress: stories closed of all (`totals.storiesClosed`/`totals.stories`), tasks closed of all (`totals.tasksClosed`/`totals.tasks`), and the user's tasks (`yourTasks.closed`/`yourTasks.total` closed, `yourTasks.closedInPeriod` in the period); then, when any is not null, one line of the user's task hours: Spent Time `yourTasks.spentTime`h, Estimate `yourTasks.estimate`h, Spent Time of the tasks closed in the period `yourTasks.spentInPeriod`h. Then, per entry of `stories`: one line `#ref subject — status — people` (`people` joined with `, `), marked as the user's story when `yours`, with that ticket's due date and due status from `tickets` when it is one; then a table `Task | Status | Assignee | Closed | Spent | Estimate` with every entry of its `tasks`: `#ref subject`, `status`, `assignee` with `(you)` when `yours` (`—` when null), local `closedAt` (`—` when null), `spentTime`h and `estimate`h (`—` when null; leave both columns out of a sprint where every task has both null). Then `tasksWithoutStory`, when not empty, as one more such table under a line naming them as tasks without a story.
7. **Warnings**: one bullet per non-empty list of `warnings`, its tickets in their order: Overdue (`overdue`), no due date (`noDueDate`), no estimate, neither points nor Estimate (`noEstimate`), still `Ready` on or after the latest start day (`lateStart`), and At risk (`atRisk`), each At risk ticket followed by its `plannedFinishDay`, its `dueDate` and its `sharingTickets`. All empty: say there is no warning, in one line.
8. **Re-plan proposal** (only when `replan` is not empty): a table `Ticket | Subject | Due | Proposed due | Shares its days with` with one row per entry, in order, each followed by its `comment` as printed (Vietnamese, it is what goes onto Taiga). Then say, in the user's language: nothing has been written to Taiga; replying "approve the re-plan" (or "duyệt re-plan") has `taiga-update-ticket` set each proposed due date with its comment, through `taigent due`.
9. **Notes**:
   - `*` = estimated (from points, or from the Estimate field: `estimateSource`) because no Spent Time was entered (when any effort reads `*`); `†` = the Spent Time of its tasks, the story having none of its own (when any effort reads `†`).
   - Each `notes.bulkCloses` run: `count` tickets closed between `first` and `last` (local time), with their tickets; their closing day may be later than when the work was actually done (a **Bulk close**).
   - `notes.missingEffort`: the tickets with neither Spent Time nor an estimate.

Done when the report has its header with its scope, the summary, every day of `days` and of `plan.days`, every project of `summary.projects`, every sprint of `sprints` with every story and task, every non-empty warning list, every `replan` entry with how to approve it, and a note for every bulk close and every ticket missing effort. The report is the whole job: statuses, due dates and Spent Time stay as people set them on Taiga, and the re-plan stays a proposal.
