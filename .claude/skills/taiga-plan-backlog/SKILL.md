---
name: taiga-plan-backlog
description: "Taiga backlog planning into the backlog manifest (epics, stories, tasks, issues), files only. Use when turning a spec or PRD into a Taiga backlog, adding or changing epics, stories, tasks or issues (bugs, questions, enhancements) of an existing manifest, or answering the BA/PO review comments in review.yaml."
allowed-tools: Bash(npx taigent validate *) Bash(npx taigent plan *) Bash(npx taigent preview *) Bash(npx taigent snapshot *) Bash(npx taigent adopt *) Bash(npx taigent pull *) Bash(npx taigent review resolve *) PowerShell(npx taigent validate *) PowerShell(npx taigent plan *) PowerShell(npx taigent preview *) PowerShell(npx taigent snapshot *) PowerShell(npx taigent adopt *) PowerShell(npx taigent pull *) PowerShell(npx taigent review resolve *) mcp__taiga__listProjects
---

# Taiga plan backlog

Turn a spec into the **backlog manifest** `taiga/<slug>/backlog.yaml`, and answer the review comments of the Business Analyst / Product Owner in `taiga/<slug>/review.yaml`. This skill writes repository files only. Taiga changes later, through `taiga-apply-backlog` (Claude Code `/taiga-apply-backlog`, Codex `$taiga-apply-backlog`), after a human has reviewed the manifest.

## 0. Check the setup

Run every command from the **project root**, the directory holding the manifests root `taiga/`. `npx taigent` runs the taigent the project pins, else the global one (`npm i -g taigent`); when npx cannot run taigent at all, stop and run the `taiga-setup` skill. The **taigent root** is the project root when its `package.json` has `taigent` as `name` (the taigent repository), else `node_modules/taigent/` when the project installs taigent, else the global install (the `taigent` folder in the directory `npm root -g` prints).

Taiga MCP tool names below are those of the `taiga` server; your agent prefixes them (Claude Code: `mcp__taiga__listProjects`). Without them, run `taiga-setup` too.

## Reference

In the taigent root:

- `docs/taiga/conventions.md`: Taiga is the source of truth, plan → review → apply (§1), tags (§4), keys (§5), epic/story/task/issue templates (§6; issues §6.4), allowed commands and banned MCP tools (§10). Read §1 and §4–§6 before editing.
- `docs/cli.md`, section "Manifest layout": the `backlog.yaml` schema. Fields it does not list are rejected. Section "Commands": the `plan --json` output. Sections "Snapshot", "Adopt", "Pull" and "Baseline and remote edits". Section "Review": the `review.yaml` format, `taigent preview` and `taigent review`.

Run each `npx taigent …` command exactly as written, alone in its own shell call from the project root, and branch on its exit code (all codes: `docs/cli.md` §Exit codes).

## 1. Gather the inputs

- **Spec**: the path, URL or text the user gave; a one-line request such as "add a password-reset story under AUTH" or a bug report ("login fails with a long password") is a spec too. Read all of it. A request to answer the review ("xử lý comment review") needs no other spec: the open comments of `review.yaml` are the spec.
- **Slug**: the project the user named. With exactly one directory under `taiga/`, use it; otherwise ask. A slug without a `taiga/<slug>/` directory: check with `listProjects` that the project exists on Taiga; when it does not, plan anyway, skip the Taiga reads, adoptions and settling of steps 2–3, and name `taiga-bootstrap-project` as the step before apply in your report.

Done when you have read the spec and know the slug.

## 2. Read what exists

1. Run `npx taigent snapshot --project <slug>`. It writes `taiga/<slug>/snapshot.json` (git-ignored, never commit it): every epic and every open story, task and issue, hand-made ones too, with full descriptions. Read that file instead of any Taiga MCP list. Exit 2 or 5: Taiga cannot be read; carry on from `taiga/<slug>/state.json` and the baseline, skip 3 and step 3, and name this gap in your report, with `taiga-setup` as the fix when the message names a missing `TAIGA_*` variable or a refused login.
2. `taiga/<slug>/backlog.yaml`, when present, is the **baseline**; with one, run `npx taigent plan --project <slug> --json` (without one, go to 3). It only reads Taiga.
   - **Exit 0 or 3**: operations with action `skip`, `update` or `adopt` are manifest items already on Taiga, with their `id` and `ref`; `orphans` are `src:`-tagged items whose key has left the manifest; `handMadeChildren` are hand-made stories and tasks under backlog items.
   - **Exit 6**: some items are blocked; settle them in step 3 first.
   - **Exit 4**: the baseline breaks a convention. Fix every problem listed (`--json`: `error.issues`, each with `path` and `rule`; `npx taigent validate --project <slug>` lists the offline ones), and run plan again. Rule `issue-value` names an issue `type`, `severity` or `priority` the project does not define; its message lists the names that exist.
   - **Exit 2 or 5**: as for the snapshot above.
3. **Hand-made items** are the snapshot items whose `key` is `null` (no `src:` tag) and that no backlog item adopts by `ref`. For each one the spec touches, name its type, `#ref`, subject and why it matters: it **duplicates** work the spec asks for, the spec **needs an edit** of it, or it is a **needed parent** of a new story or task. Ask the user about each item separately: "Adopt #<ref> <subject> as `<KEY>`?" Only after a yes for that item, run `npx taigent adopt --project <slug> --ref <n> --key <KEY>`, adding `--epic <KEY>` for a story or `--story <KEY>` for a task (its manifest story; adopt that story first). A story linked on Taiga to epics (its `epics` in the snapshot) needs one of them as `--epic`: adopt that epic first; a story linked to none goes under the manifest epic the spec puts it in, and the plan then shows its `link`. Adopt only the items the user confirmed: never their children (stories under an adopted epic, tasks under an adopted story) implicitly; each child is its own question. Exit 2 names why adopt refused (closed, already tagged, wrong parent, `backlog.yaml` changed meanwhile…); exit 4: the new item breaks a manifest rule. A refused or unconfirmed item stays hand-made: never add a second manifest item for the same work, and name it in your report.

Done when every snapshot item the spec touches is known as a manifest item, an orphan, an adopted item or hand-made work the user chose to leave, or Taiga could not be read and your report will say so.

## 3. Settle blocked items

Skip this step unless plan exited 6. Its `blocked` list names each item with its `kind` and `fields` (`baseline`, `taiga`, `manifest` values). An item being adopted is compared with the values `adopt` copied, so an edit on Taiga after `adopt` blocks it too. Explain each to the user in plain words:

- **`remote-edit`**: someone changed the item on Taiga since taigent last wrote or adopted it; the manifest did not change. Taiga is the source of truth: run `npx taigent pull --project <slug> --key <KEY>`, which writes Taiga's values into `backlog.yaml`. Only when the user, having seen the change, deliberately wants the manifest's values back on Taiga, run `npx taigent pull --project <slug> --key <KEY> --keep-manifest` instead (the next plan proposes an update).
- **`remote-edit` on field `tags` of an item whose `src:<key>` tag is gone from Taiga**: someone removed the tag that binds it. Offer the two ways out: restore the `src:<key>` tag on Taiga (the user does it there), or write the item's `ref: <n>` in `backlog.yaml` so apply adopts it again. `pull` refuses this item.
- **`both-edited`**: both Taiga and the manifest changed, differently. Show all three versions per field, merge with the user field by field, write the merge into `backlog.yaml`, then run `npx taigent pull --project <slug> --key <KEY> --keep-manifest`.
- **`unknown`**: no baseline, and the manifest differs from Taiga. The first plan after upgrading taigent shows every item applied earlier that differs from Taiga as `unknown`: explain that once for the whole group, not item by item, and propose `npx taigent pull --project <slug>` (all blocked items, Taiga wins), unless the user picks items to keep with `--keep-manifest`.

A pulled item's review verdict turns stale. A legacy story without `acceptance_criteria` and `spec` (as `adopt` writes it) always pulls: it takes Taiga's whole description. **Exit 4, kind `pull`**: Taiga's values of `error.key` do not fit the manifest (nothing was written for any item); `error.description` holds Taiga's raw description. Rewrite that item in `backlog.yaml` from it in the item's **own** format, keeping its meaning: a user-story-format story in the user story format (conventions §6.1); a legacy story with `acceptance_criteria`, by re-splitting its description and criteria with the user. Never convert a legacy story to the user story format. Then run `npx taigent pull --project <slug> --key <KEY> --keep-manifest`, and name the item in your report so the reviewer checks it. Exit 2 from `pull`: the `--key` is not in `backlog.yaml` or not on Taiga yet, or `backlog.yaml` changed while pulling (run it again). Then run plan again; done when it no longer exits 6.


## 4. Edit the manifest

Patch the baseline in place with targeted edits, leaving every other line untouched, so the git diff shows only what the spec changes:

- Keep every existing item with its `key` (conventions §5), position and comments.
- Change an existing item's `subject`, `description`, `acceptance_criteria`, `use_case`, `scenarios`, `spec`, `tags`, or an issue's `type`, `severity` or `priority`, where the spec changes it.
- Add new work as new items under the epic or story it belongs to, with new keys. A bug, question or small enhancement the spec reports is an **issue**: a new entry of the top-level `issues` list, not a story.
- Keep items the spec no longer covers, and list them in your report: the user decides whether to remove them (a removed item becomes an orphan on Taiga, never deleted).
- No baseline yet: create `taiga/<slug>/backlog.yaml` following the schema in `docs/cli.md`.

Shape every epic, story, task and issue per conventions §4–§6, and write subjects and descriptions in the spec's language. Story format (conventions §6):

- Every **new** story uses the user story format (§6.1): `subject` is the Summary, plus `use_case` and `scenarios` (one or more Given, exactly one When, exactly one Then per scenario). `plan` exits 4 with rule `story-format` for a new story in the legacy format. Run the §6.1 quality check, and split a story that needs several When/Then or carries several goals.
- An **existing** story keeps its current format (the legacy format, `description` + `acceptance_criteria`, §6.2) when you edit it, unless the user asks to convert it; a conversion rewrites its Taiga description, so name it in your report.
- The status, assignee, estimate and due date of a new story or task go in its `on_create` (§6.5), written once at creation. `taiga-apply-backlog` asks them just before apply; write `on_create` here only with values the user stated, and keep an existing `on_create` as it is.

Issues (conventions §6.4): `subject` states the symptom; `description` follows the "Steps to reproduce / Expected / Actual" template for a bug; `type`, `severity` and `priority` are the exact names of the project's values (§6.4 says how to choose them; the default templates have `Bug`/`Question`/`Enhancement`, `Wishlist`…`Critical`, `Low`/`Normal`/`High`). Never write a status, assignee or sprint: people set them on Taiga. When the spec does not say how severe or urgent a bug is, pick per §6.4 and name your choice in the report.

Done when every requirement of the spec maps to a story or task, every reported bug or question to an issue, or is named as out of scope in your report.

## 5. Answer the review

`taiga/<slug>/review.yaml` holds, per item key, the reviewer's `verdict` (`approved` or `changes`) and their `comments`; the reviewer records them with `taiga-review-backlog`. Skip this step when the file is absent. `npx taigent preview --project <slug>` (offline) shows every item with its review status and open comments, each with its id (`c1`, `c2`, …).

For each open comment:

1. Address it by editing `backlog.yaml` with the rules of step 4: the comment's item key names what to change.
2. Then run `npx taigent review resolve --project <slug> <KEY> <comment-id> -- <reply>`, the reply a short answer in Vietnamese saying what changed, e.g. `-- Đã thêm tiêu chí khoá tài khoản sau 5 lần sai.` It marks the comment resolved with that reply. Exit 2: the key or the comment id is not there; run `preview` again and use the ids it shows.
3. A comment that needs a decision you cannot take from the spec, or that you disagree with: leave the manifest and the comment open, and list it in your report with your question or reason, for the reviewer.

Answer comments only through `npx taigent review resolve`, never by editing `review.yaml` by hand. The verdicts and the comments themselves belong to the reviewer: never set, change or remove a verdict (this skill has no command for it), and never add or remove a comment. An item edited after its `approved` verdict becomes **stale** (its digest changed) and goes back to the reviewer. An entry whose key `backlog.yaml` no longer has (the user had you remove the item, or rename its key before apply) stays in `review.yaml` and is ignored: validate accepts it, preview lists it under `unknownReviewKeys`. Renaming a key before apply drops its review: tell the user the reviewer reviews that item again under its new key.

Done when every open comment is resolved or listed in your report with your question.

## 6. Validate

Run `npx taigent validate --project <slug>`; it checks `review.yaml` too. Exit 4 prints each problem as `file: path: message [rule]`; fix every one and run it again. Done when it exits 0.

## 7. Report

Tell the user:

- keys added, and keys changed with the fields that changed; for new issues, the `type`, `severity` and `priority` you chose;
- items the spec no longer covers;
- hand-made Taiga work that overlaps the spec (adopted, or left hand-made and why), blocked items settled and how (pulled, kept manifest, merged, rewritten after a pull parse failure), and any part of Taiga that could not be read;
- review comments answered (key, comment id, reply), comments left open with your question, and approved items you changed (now stale);
- next step: the reviewer checks the backlog and records verdicts with `taiga-review-backlog` (`/taiga-review-backlog`, Codex `$taiga-review-backlog`; it runs `npx taigent preview --project <slug>`), reads `git diff taiga/<slug>/`, then run `taiga-apply-backlog` (`/taiga-apply-backlog`, Codex `$taiga-apply-backlog`). An `approved` verdict is not the user's consent to apply.

Taiga stays read-only in this skill: read it only through `npx taigent snapshot`, `npx taigent plan` and `listProjects`; `adopt`, `pull` and `review resolve` write local files only (conventions §10).
