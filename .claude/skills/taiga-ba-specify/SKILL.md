---
name: taiga-ba-specify
description: "Requirements specification: words requirements one thought each, adds acceptance criteria as concrete examples, quantifies non-functional requirements, links each to its parent and source in requirements.yaml, and renders analysis/srs.md (SRS/BRD) from the catalogue. Use when writing or rewriting requirements, acceptance criteria or NFRs, producing an SRS, BRD or specification document, or fixing findings of a requirements review."
allowed-tools: Bash(npx taigent validate *) Bash(npx taigent trace *) PowerShell(npx taigent validate *) PowerShell(npx taigent trace *)
---

# BA specify

Turn the draft catalogue into requirements a developer can build and a tester can check, then render the
specification document. Writes `taiga/<slug>/requirements.yaml` and `analysis/srs.md`. Files only.

## 0. Before you start

In the taigent root, read `docs/ba/workflow.md` (its Rules hold for every step), `docs/ba/quality.md` (the rules you
write against) and `docs/ba/templates/srs.md`. Slug as the workflow says. Read `requirements.yaml`, `analysis/brief.md`,
`analysis/glossary.md`, the models and the elicitation notes their sources cite. Scope: the ids the user names, else
every active requirement; a verification report (`analysis/reviews/*-verification.md`) the user points to makes its
open findings the scope.

## 1. Word each requirement

For each requirement in scope, edit it in place (keep its id):

1. **Statement** per the wording rules of `docs/ba/quality.md`: the responsible entity as subject, one modal verb,
   explicit conditions, glossary terms, no vague or open-ended words, units on quantities. Two thoughts → split into
   `FR-n.1`, `FR-n.2` (`derives_from` the original, which keeps its id and becomes their parent).
2. **Acceptance**: how a tester tells it is met, as concrete examples with real values; for a rule, the examples that
   show each outcome. These become the Gherkin scenarios of the stories later.
3. **NFR**: measure, target and condition ("95 % of searches within 2 s at 500 concurrent users"), by ISO 25010
   characteristic; a quality nobody quantified → a `Q-n` for the stakeholder, not an invented number.
4. **Links**: `derives_from` the `BR`/`SR` it serves (every `FR` serves one), `depends_on` what must exist first,
   `rationale` when the reason is not obvious, `source` kept and extended.
5. **Status**: `draft` → `proposed` once it meets the rules and has acceptance. Never `approved`: that is
   `taiga-ba-prioritize`'s gate.

What you cannot word without guessing becomes a `Q-n` with `ask` and `affects`; the requirement stays `draft`.

Run `npx taigent validate --project <slug>` alone in its shell call and fix every issue until it exits 0. Then run
`npx taigent trace --project <slug>`; for each finding on a requirement in scope (`vague-term`, `compound`,
`no-acceptance`, `unmeasured-nfr`, `no-source`), fix it or note why it stays (a term the glossary defines precisely).

Done when every requirement in scope is `proposed` with acceptance, or `draft` with the question that blocks it, and
trace shows no finding on them that you have not explained.

## 2. Render the specification

Write `analysis/srs.md` from the template and the catalogue: every active requirement under its section with its id
as heading (the anchor stories link to), statement, rationale, acceptance, priority, status and approver, links,
sources and backlog keys; rules, NFRs, constraints, open questions, and the trace matrix (`npx taigent trace`). Copy
from the catalogue; change nothing there while rendering. Keep the document in the sources' language.

Done when every active requirement of the catalogue appears in `srs.md` exactly once.

## 3. Report

In the user's language: ids reworded, split, moved to `proposed`; questions opened (by stakeholder); trace findings
left and why; the next step: `taiga-ba-check-requirements` to verify the set, then `taiga-ba-prioritize` for the
baseline. `taiga-upload-docs` publishes `srs.md` on the wiki.
