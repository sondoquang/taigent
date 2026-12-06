---
name: taiga-update-ticket
description: "Move your own Taiga tickets or tasks to another status, comment on one, or approve the re-plan of their due dates, at once. Use for close, done, or move ticket #N or task #N, for closing the tickets of the end-of-day reminder, for approving the re-plan, or for commenting on a ticket or task."
allowed-tools: Bash(npx taigent tickets *) Bash(npx taigent status *) Bash(npx taigent comment *) Bash(npx taigent due *) PowerShell(npx taigent tickets *) PowerShell(npx taigent status *) PowerShell(npx taigent comment *) PowerShell(npx taigent due *)
---

# Update my ticket

Change the status of, comment on, or set the due date of **tickets** (`GLOSSARY.md`: user stories assigned to the user the `taigent` CLI logs in as), and change the status of or comment on the user's own **tasks** (a task assigned to them, e.g. its FE or BE part). The user's message is the confirmation: once each item and change is unambiguous, run the command straight away. Two moves need more answers first: into `Ready for test` or `Done` (a task: `Closed`) the hours spent (Spent Time) and, for an item whose due date has passed, the reason it is late (its **Late reason**), and into `Done` or `Closed` the confirmation that it was tested and passed (step 4). Due dates are set on tickets only. The request often arrives from Telegram, in answer to the **End-of-day reminder** (`docs/cli.md` §Notify and §Telegram, in the taigent root that `taiga-setup` names); answer there with one short message.

It works from any directory: `npx taigent` runs the taigent the project pins, else the global one (`npm i -g taigent`), with the user's stored login. When npx cannot run taigent at all, name `taiga-setup` as the fix.

## 1. Read the tickets

Run `npx taigent tickets --from <today> --to <today> --eod --json` (today as `YYYY-MM-DD`, local time) alone in its own shell call. The chat holds no copy of the end-of-day reminder (a bot receives none of its own messages), so every set below is rebuilt from this JSON. The user's tickets are those of `tickets` and of `outsidePeriod` (the planned tickets that are not today's, such as those due later). The user's tasks are the entries of `sprints[].stories[].tasks` and `sprints[].tasksWithoutStory` whose `yours` is true (only in a project run in sprints; a task elsewhere is named by its ref and project). The reminder's tickets are those whose `isFinished` is false and whose `dueDate` is `today` or earlier, and `--eod` plans from the next working day as the reminder does, so `replan` holds the reminder's entries. When this conversation already shows a `taiga-my-tickets` report, leave out `--eod`: the re-plan to approve is the one that report showed.

Done when you hold its JSON.

## 2. Pick the change

- **Close** ("close them", "đóng hết", "đóng #84", "xong", "done", "close"): `Ready for test`, the ticket or task waiting for QA/QC.
- **`Done`** (a task: **`Closed`**): only when the user asks for `Done` or `Closed` by name; it is confirmed in step 4.
- Another status: its name from `docs/taiga/conventions.md` §7 (story: `In progress`, `Ready for test`…; task: `New`, `In progress`, `Ready for test`, `Closed`, `Needs Info`), as the user wrote it.
- **A comment**: the user's words, as written.
- **Approve the re-plan** ("approve the re-plan", "duyệt re-plan", "ok re-plan"): each `replan` entry's `proposedDueDate` with its `comment`, as printed.

Done when the request is one status, one comment or the re-plan.

## 3. Find the tickets

For a status or a comment, pick from the user's tickets (`tickets` and `outsidePeriod`) whose `isFinished` is false and from the user's tasks whose `isClosed` is false (a status other than close may also name a finished one by ref):

- **A ref with its project** ("#84 in vigo-auth", "task #120 in vigo-auth"): that ticket or task. A ref that is in neither list may still be one of the user's tasks: run the command, and the CLI says when it is not theirs.
- **A ref alone** ("đóng #84"): the ticket or task with that `ref`; when refs collide across projects, ask which project.
- **Words** ("the login ticket", "the BE task of the login story"): the ticket or task whose `subject` (or whose story's `subject`) they match; with several or none, list the candidates (`#ref subject (project)`) and ask.
- **No ticket named** ("đóng hết", "close them", "xong rồi đóng hộ tôi"): the end-of-day reminder's tickets of step 1. None: say there is nothing to close.

For the re-plan: in answer to the end-of-day reminder, the `replan` entries of its tickets; otherwise every `replan` entry, in their order. Refs or projects named ("duyệt re-plan #2"): only those entries. `replan` empty: say there is no re-plan to approve; the plan already fits the due dates.

Done when every ticket is a `ref` and a project slug, with nothing left to guess.

## 4. Ask what the move needs

Skip this step for a comment, a re-plan, or a status other than `Ready for test`, `Done` and a task's `Closed`. Ask every question below in one go, in the user's language: with the agent's question tool, a quick form (Claude Code `AskUserQuestion`, a form or dialog in other agents); on Telegram, or with no such tool, one short message. Without any way to ask (a headless run), write nothing for these items and name what is missing.

- **Spent Time**, for each ticket moving into `Ready for test` or `Done` whose `spentSource` in step 1's JSON is not `story` (the story has no Spent Time of its own), and each task moving into `Ready for test` or `Closed` whose `spentTime` is null: the hours spent on it, a number above 0, one field per item. Hours the user already gave ("đóng #84 3h", "#84 mất 2.5 giờ") are the answer for that item: do not ask again.
- **Reason it is late**, for each ticket moving into `Ready for test` or `Done` whose `dueDate` in step 1's JSON is before today: the reason in the user's words, one required text field per ticket, "#84 <subject> quá hạn từ <DD/MM>: lý do trễ?". A task's due date is not in that JSON: the CLI asks for it (step 5). A reason the user already gave ("đóng #84, trễ vì chờ API") is the answer for that item: do not ask again. Never write one for them. No answer leaves that item as it is; say so in the report. The reason goes onto Taiga with the move, and `taiga-my-tickets` shows it instead of warning about the ticket.
- **Tested and passed**, for each ticket moving into `Done` and each task moving into `Closed`: a yes/no per item, "#84 <subject> đã test và passed?", preselected to no. Only a yes moves that item; a no or no answer leaves it as it is, and say so in the report.

Done when every item of step 3 has its hours (or keeps the Spent Time it has), every overdue one its reason, and every item for `Done` or `Closed` a yes, or is dropped with its reason.

## 5. Write

For each item, one command alone in its own shell call, in the order of step 3:

- Status: `npx taigent status --project <slug> <ref> <status words>`, e.g. `npx taigent status --project vigo-auth 84 Ready for test` (the words need no quotes), with `--spent <hours>` when step 4 gave its hours, `--reason '<text>'` when step 4 gave its reason (in single quotes, any single quote in it dropped), and `--tested` for `Done` (a task: `Closed`) once step 4 has its yes: `npx taigent status --project vigo-auth 84 --spent 3 --reason 'chờ API bên đối tác' --tested Done`. The same command moves a task: `npx taigent status --project vigo-auth 120 --spent 2 --tested Closed`.
- Comment: `npx taigent comment --project <slug> <ref> '<text>'`, the text in single quotes with any single quote in it dropped; a ticket or a task.
- Re-plan entry: `npx taigent due --project <project> <ref> <proposedDueDate> -- '<comment>'`, the entry's `comment` in single quotes with any single quote in it dropped. Approving the same entry twice is harmless: the command then changes nothing.

Exit 2 names what is wrong (an item not assigned to the user, an unknown status with the valid ones listed, an invalid day, a missing Spent Time, reason or `--tested`): relay it and go on with the next item. Exit 2 `needs the reason it is late`: the item's due date has passed; ask its reason as in step 4, then run it again with `--reason`. Exit 2 `attribute "Spent Time"` with `--spent has nowhere to go`: that project keeps no Spent Time for that kind of item; run the same command once more without `--spent`. Exit 5 `conflict`: someone changed the item meanwhile; run `taigent tickets` again and retry that item once. Exit 2 `not logged in`, or exit 5 naming a refused or expired login: stop and name `taiga-setup` as the fix.

Done when every item of step 3 has run its command.

## 6. Report

One line per item from the command's output, in the user's language: `#84 Login form (vigo-auth): In progress → Ready for test, Spent Time none → 3h, with the reason`, `#120 BE: login API (task, vigo-auth): In progress → Closed, Spent Time none → 2h`, `#2 Export (vigo-medical-hub): due date 2026-11-20 → 2026-11-23, with a comment`, already in that status or due date, left as it was (not confirmed tested, or no reason given for an overdue item), or the error. Moving 3 or more tickets to `Done` within a minute shows as a **Bulk close** in `taiga-my-tickets`: when that happens, say so in one line. After a close to `Ready for test`, add that `Done` (a task: `Closed`) follows once QA/QC has tested them.

Done when the user has every item's outcome.
