---
name: taiga-ticket-context
description: "Bring a Taiga ticket's full context into a coding session: a user story, task or issue with its description, acceptance criteria, tasks, parent story, attachments, comments and linked requirements, read from Taiga (the BA may work only there). Then the developer picks the engineering skill to work with (grill-me, grill-with-docs, wayfinder, to-spec, to-tickets, prototype, tdd, implement, diagnosing-bugs…), and the links to the spec, issues and PR can be posted back as a comment. Use when a developer starts or resumes work on a Taiga item: work on #84, pick up the login story, what does task #120 ask for."
allowed-tools: Bash(npx taigent show *) Bash(npx taigent tickets *) Bash(npx taigent trace *) Bash(npx taigent comment *) Bash(gh issue view *) PowerShell(npx taigent show *) PowerShell(npx taigent tickets *) PowerShell(npx taigent trace *) PowerShell(npx taigent comment *) PowerShell(gh issue view *)
---

# Taiga ticket context

Turn one Taiga item into the context a developer works from, then step aside: **the developer chooses how to work**. This skill reads and presents. It never picks the next engineering skill, never chains one on its own, and never plans the code. The Business Analyst may have worked only on Taiga, outside this repository, so Taiga is the source; local analysis files add to it when they exist.

`npx taigent` runs the taigent the project pins, else the global one, with the user's stored login. When it cannot run, or says `not logged in`, name `taiga-setup` as the fix.

## 1. Pick the item

- **A ref with its project** ("#84 in vigo-auth"): that item.
- **A ref alone**: the project is the single `taiga/<slug>/` folder of the repository, or the one this conversation already uses; otherwise ask which project.
- **Words, or no item** ("the login story", "what should I work on?"): run `npx taigent tickets --from <monday> --to <sunday> --json` for the current week (local days) alone in its own shell call. Your open tickets are the entries of `tickets` and `outsidePeriod` whose `isFinished` is false. Your open tasks are in `sprints[].stories[].tasks` and `sprints[].tasksWithoutStory`, where `yours` is true and `isClosed` is false. List the candidates that match (`#ref subject (project, status)`), then ask which one. Someone else's item is fine too, when the developer names it.

Done when you hold one ref and one project slug.

## 2. Read it from Taiga

Run `npx taigent show --project <slug> <ref> --json` alone in its own shell call. It reads any user story, task or issue of the project, whoever it is assigned to. From its JSON:

- `type`, `subject`, `status`, `isBlocked` with `blockedNote`, `assignees`, `dueDate`, `sprint`, `url`, `key` (the backlog key from the item's `src:` tag, or null for an item made by hand on Taiga).
- `description`: for a story, the user story and its acceptance criteria (Gherkin scenarios, `docs/taiga/conventions.md` §6 in the taigent root). For a task, its definition of done. For an issue, the report.
- `tasks` (story): every task, with its status, assignee and description. `story` (task): the parent story. `epics` (story) and `issue` (type, severity and priority of an issue).
- `customAttributes`, `attachments` (name and link), `comments` (oldest first: decisions and answers the BA or PO gave on Taiga live here).

For a **task**, run `show` again for its parent story (`story.ref`): the task does part of that story, and the story's acceptance criteria are what its result is tested against. Exit 2 means the ref is not a story, task or issue of that project (an epic, a wiki page, or no such item): relay the message and go back to step 1.

Done when you hold the item's JSON, plus its parent story's for a task.

## 3. Add what the repository holds

The repository may hold none of the following. That is normal when the BA works outside it: skip what is missing and say so in the brief.

- **Requirements**, when `taiga/<slug>/requirements.yaml` exists and the item has a `key`: run `npx taigent trace --project <slug> --json` and take the requirements whose trace lists that key (or the parent story's key, for a task). For each, its id, statement, acceptance examples, NFR measures, business rules and open questions `Q-n` from `requirements.yaml`.
- **Analysis**: the files of `taiga/<slug>/analysis/` that those requirements cite (models, glossary, decisions). Read only what they cite.
- **A spec link** in the description (a `spec:` line, or a URL): a GitHub issue through `gh issue view <n> --json number,title,body,comments`; a repository file by reading it. Do not open other URLs; list them.
- **Domain docs** the engineering skills use (`GLOSSARY.md`, `CONTEXT.md`, `docs/adr/`): note that they exist. The developer's chosen skill reads them itself.

Done when every source above was read, or noted as absent.

## 4. Write the brief

Write in the user's language. Quote the acceptance criteria, definitions of done and comments **verbatim**: never paraphrase, merge or invent a scenario.

1. **Header**: `#ref subject` (type, status, project), assignees, due date, sprint, Taiga link, backlog key.
2. **What it asks**: the user story or report, verbatim.
3. **Acceptance criteria**: the scenarios, verbatim. For a task, its definition of done, then the parent story's scenarios.
4. **Tasks**: one line per task: `#ref subject — status, assignee`. Mark yours.
5. **Rules and constraints**: the linked requirements, business rules and NFR measures of step 3, by id.
6. **Decisions and open points**: the comments that decide or ask something, with author and date, and the open questions `Q-n`.
7. **Attachments and links**: name and link of each one.
8. **Gaps**: what a developer would trip on. For example: no acceptance criteria, a blocked item and why, a task in `Needs Info`, an open question, a due date already past, no requirement or spec behind the story, or a story the BA wrote outside this repository with no local analysis.

Done when the brief is written. It stays in this conversation, so the skill the developer picks next reads it from here. For a later session, `/handoff` saves it.

## 5. Hand over to the developer

Look at which engineering skills this repository has: the folders of `.agents/skills/` and `.claude/skills/`. Show the ones present, one line each, as options. The developer chooses; **do not run any of them yourself**, and do not suggest an order beyond the choice in front of them.

- `grill-me`: talk the plan through until it is sharp.
- `grill-with-docs`: the same, recording terms in the glossary and decisions as ADRs as they settle.
- `wayfinder`: work too big for one session, mapped as decision tickets.
- `prototype`: a throwaway to settle a design question first.
- `to-spec`, then `to-tickets`: a spec, then vertical-slice tickets in the repository's own issue tracker.
- `tdd`, `implement`: build it, test first or from what is already decided.
- `diagnosing-bugs`: for an issue reporting a bug.
- `codebase-design`, `domain-modeling`: shape a module, or a term and an ADR.

When none of them is in the repository, say that `npx taigent setup --project` installs them, and that `/setup-matt-pocock-skills` then sets this repository's issue tracker and domain docs once.

Work the developer finds along the way goes back to the team. It never goes onto Taiga directly from here:

- A new task or bug for the Taiga backlog: `taiga-plan-backlog`, then review and `taiga-apply-backlog`.
- A change to agreed scope or acceptance criteria: the BA decides. Comment the question on the story (step 6), or use `taiga-ba-change-request` when the analysis lives in this repository.

Done when the developer has the options, or has picked one.

## 6. Link back to Taiga

Do this only when the developer asks, or when they accept your offer once their work produced links: a spec, issues, a branch, a PR.

- **Comment**: `npx taigent comment --project <slug> <ref> '<text>'`, alone in its own shell call. Keep the text short and in the user's language: what was decided, then the links (spec issue, tickets, PR). Put it in single quotes, with any single quote in it dropped. It works on your own user stories and tasks. Exit 2 `is not a ticket` means the item is someone else's: give the text to the developer to post, or to its assignee.
- **Status**: hand over to `taiga-update-ticket` (`In progress` when work starts; `Ready for test` when the work is done, which asks for the hours spent). Never set a status from here.

Exit 5 `conflict`: someone changed the item meanwhile. Run the command once more.

Done when every link the developer wanted on Taiga is there, or they declined.
