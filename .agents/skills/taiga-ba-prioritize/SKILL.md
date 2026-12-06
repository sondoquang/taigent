---
name: taiga-ba-prioritize
description: "Requirements prioritisation and approval: proposes MoSCoW (or value/effort, Kano) with reasons, dependencies and the Must effort share, then records only the priorities, approvals and baseline decision the stakeholders state in requirements.yaml. Use when ranking or prioritising requirements or scope, deciding the MVP or a release scope, or recording a stakeholder's approval of requirements."
allowed-tools: Bash(npx taigent validate *) Bash(npx taigent trace *) PowerShell(npx taigent validate *) PowerShell(npx taigent trace *)
---

# BA prioritize

Prepare the prioritisation decision and record it: the agent proposes, the stakeholders decide. Writes
`taiga/<slug>/analysis/reviews/<YYYY-MM-DD>-prioritization.md` (the proposal) and, after the decision,
`priority`, `status: approved`, `approved_by` and a `decisions` entry in `requirements.yaml`. Files only.

## 0. Before you start

In the taigent root, read `docs/ba/workflow.md` (its Rules hold for every step) and `docs/ba/techniques.md`
§Prioritisation. Slug as the workflow says. Read `requirements.yaml` and `analysis/brief.md` (objectives, the agreed
prioritisation scheme and who decides the `baseline` gate). Scope: the ids the user names, else every `proposed` or
`approved` requirement.

## 1. Propose

For each requirement in scope, using the scheme `brief.md` names (MoSCoW by default; its boundaries agreed before):

- the objective it serves (through `derives_from`) and the value it brings;
- what depends on it and what it depends on (`depends_on`);
- size: the team's estimate when given, else a T-shirt size marked as the BA's guess;
- the proposed priority with a one-line reason. A `must` is something without which the release is useless, unsafe
  or illegal; "important" alone is a `should`.

Check the proposal: Musts at most about 60 % of the estimated effort, Coulds about 20 %; no `must` depending on a
lower priority; every `must` tied to an objective. Write the proposal table and these checks into the report file.

Done when every requirement in scope has a proposed priority with its reason, and the checks are written with their
result.

## 2. Decide

Show the user the table and ask what the decider (`brief.md` §7, gate `baseline`) decided, item by item or as a whole
("approve as proposed except FR-4 → could"). Record only what the user states:

- `priority` as decided;
- `status: approved` and `approved_by: SH-…` for each requirement the decider approved; `deferred` or `rejected` as
  decided;
- one `decisions` entry: `gate: baseline`, the decision in one sentence, `by`, `on`, `affects` the ids approved.

When the user is not the decider and has no decision to report, leave the catalogue unchanged and end with the
proposal to send. Run `npx taigent validate --project <slug>` alone in its shell call and fix every issue until it
exits 0.

## 3. Report

In the user's language: priorities set, requirements approved / deferred / rejected, the decision id, and the effort
share of the Musts; next step: `taiga-ba-to-backlog` to plan the approved requirements into the Taiga backlog.
