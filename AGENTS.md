## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues for `sondoquang/taigent` via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default canonical labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one root `GLOSSARY.md` plus `docs/adr/`. See `docs/agents/domain.md`.

### Questions to the user

When a skill puts a round of questions to the user (`grilling` and the skills that run it: `grill-me`, `grill-with-docs`, `triage`, `wayfinder`, `improve-codebase-architecture`), show the round as a popup the user answers by clicking. Never make the user type answers such as `1a, 2b`. The skill files stay as their authors wrote them; this rule changes only how a round is shown.

- Claude Code: `AskUserQuestion`, at most 4 questions per call, so a larger round goes in consecutive calls; `header` at most 12 characters, 2–4 options per question.
- Oh My Pi: one `ask` call per round, with one radio `<fieldset>` per question (checkboxes when more than one answer is valid).
- Keep the skill's wording for each question; its choices become the options. Put the recommended answer first, label it `(Recommended)` in Claude Code, preselect it with `checked` in Oh My Pi, and give the reason in its description. A yes/no question becomes the options "Yes" (the recommended answer) and "No".
- Never add an "Other" option: both tools add a free-text answer.
- No popup tool (Codex, headless runs, subagents): use the skill's own text format.

## Taiga setup

Each user logs in once with `npx taigent login`, in their own terminal: it stores a token in the OS credential store, never the password. Never ask for, type or write a Taiga password or token; the `taigent` CLI and the Taiga MCP server (`taigent mcp`, registered in `.mcp.json` and `.codex/config.toml`) both use that login. `TAIGA_*` variables (environment or a git-ignored `.env`) override it, for CI. To check or fix the CLI, the login or the MCP server, or to install Taigent for the user (`taigent setup`) or into another project (`taigent setup --project`), use the `taiga-setup` skill.

`package.json` pins `taiga-mcp-server` to an exact version (1.9.20), which `taiga-setup`, the `taiga-*` skills' tool notes, `docs/cli.md` and `docs/taiga/conventions.md` §10 are written against; bump them together. `npm test` fails when `.mcp.json`, `.codex/config.toml`, the entries in `taiga-setup` and the ones `taigent setup` and `taigent setup --project` write (`src/setup.ts`) differ. Everything `taigent setup --project` copies (Taigent skills, headless kit) must stay in `files` of `package.json`.

## Taiga conventions

Before creating or changing anything on Taiga, read `docs/taiga/conventions.md`: project name/slug, template and modules, prefixed tags, item keys, story/task templates, status names, wiki slugs, attachment names, the **banned MCP tools**, and the plan → review → apply workflow. Writes to Taiga go only through the `taigent` CLI (`docs/cli.md`); MCP is read/report/comment only. Run `taigent validate` after editing any manifest under `taiga/`.

The Taigent skills (`taiga-setup`, `prd-to-taiga`, `taiga-plan-backlog`, `taiga-review-backlog`, `taiga-apply-backlog`, `taiga-create-user-story`, `taiga-bootstrap-project`, `taiga-upload-docs`, `taiga-plan-sprint`, `taiga-ticket-context`, `taiga-status-report`, `taiga-my-tickets`, `taiga-update-ticket`, `taiga-dashboard`, the BA skills `taiga-ba-discover`, `taiga-ba-elicit`, `taiga-ba-model`, `taiga-ba-specify`, `taiga-ba-check-requirements`, `taiga-ba-prioritize`, `taiga-ba-to-backlog`, `taiga-ba-refine`, `taiga-ba-change-request`, `taiga-ba-uat`, `taiga-ba-daily`, and the router `ask-taigent`) have one source: `.agents/skills/`. After editing one there, run `npx taigent skills sync` to refresh the `.claude/skills/` copy; `taigent skills check` (also run by `npm test`) fails while the copies differ. Adding, removing or changing a Taigent skill: update `ask-taigent` in the same change.

## Business analysis

The `taiga-ba-*` skills run the BA workflow of `docs/ba/workflow.md` (artifacts under `taiga/<slug>/analysis/`, the requirements catalogue `taiga/<slug>/requirements.yaml`, the human gates); `docs/ba/quality.md`, `docs/ba/techniques.md` and `docs/ba/templates/` are their shared reference. They write repository files only and record an approval or decision only on a stakeholder's stated word. After editing `requirements.yaml`, run `taigent validate`; `taigent trace` reports coverage and wording findings. The evidence behind the workflow is `docs/research/business-analysis-workflow.md`.

## Headless runs

Run a skill without interaction with `tools/taiga/run-skill.ps1` (PowerShell) or `tools/taiga/run-skill.sh` (sh), e.g. `.\tools\taiga\run-skill.ps1 claude taiga-status-report <slug>`; `--dry-run` prints the command only. The standard allowlist (Taiga MCP read tools + `npx taigent` commands) lives in `tools/taiga/allowlist.txt` only: never add an MCP write tool or a banned tool to it. Under `codex exec` the shell gets the same limit from the PreToolUse hook `.codex/hooks/taigent-shell-guard.mjs` (reads the allowlist) and the execpolicy rule `.codex/rules/taigent.rules` (runs the taigent commands outside the sandbox; keep its command list equal to the allowlist's). See `docs/headless.md` (also for how `codex exec` handles MCP approvals and shell commands unattended).
