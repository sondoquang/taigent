---
name: taiga-ba-elicit
description: "Requirements elicitation: prepares interviews, workshops and questionnaires per stakeholder, and turns meeting notes, transcripts, emails or documents into numbered notes, draft requirements, business rules, open questions and glossary terms, each citing its source line. Use when preparing a meeting with stakeholders, or when the user brings meeting minutes, a transcript, an email thread or a document to analyse."
allowed-tools: Bash(npx taigent validate *) Bash(npx taigent trace *) PowerShell(npx taigent validate *) PowerShell(npx taigent trace *)
---

# BA elicit

Two branches: **prepare** a session (the plan and its questions) or **process** what a session or document produced
(notes, candidates, questions). One file per session: `taiga/<slug>/analysis/elicitation/<YYYY-MM-DD>-<topic>.md`.
Files only.

## 0. Before you start

In the taigent root, read `docs/ba/workflow.md` (its Rules hold for every step) and `docs/ba/templates/elicitation.md`;
`docs/ba/techniques.md` §Elicitation helps choose the technique. Slug as `docs/ba/workflow.md` says. Read
`taiga/<slug>/requirements.yaml` (stakeholders, requirements, open questions) and `analysis/brief.md` when they exist;
without them, suggest `taiga-ba-discover` first, and go on only if the user wants to.

Branch: the user brings notes, a transcript, an email or a document → **process** (step 2). Otherwise → **prepare**
(step 1).

## 1. Prepare a session

1. Settle with the user: goal, technique (interview, workshop, observation, document analysis, survey, prototype
   walkthrough), participants (stakeholder ids), date.
2. Write the Plan section: goal, technique, participants, inputs to read first, logistics.
3. Write the questions per participant: open questions first ("Walk me through …", "What happens when …"), then
   probes on exceptions, volumes, frequencies, rules, data, reports, who else is affected. Aim every question at an
   objective, a requirement or an open `Q-n` of the catalogue, and include every open question whose `ask` is a
   participant.

Done when every open question for these participants is in the plan and every question says why it is asked. Report
the file and stop; process it after the session.

## 2. Process the results

1. **Notes.** Rewrite the input as the Notes section: one statement per numbered line `L1`, `L2`, …, each prefixed
   with the speaker's stakeholder id (`[SH-OPS]`), in the source's language, keeping its meaning; drop small talk;
   keep numbers, examples and exceptions verbatim. Status: `unconfirmed`.
2. **Candidates.** For every need, behaviour, quality or constraint stated, a candidate requirement in Results and in
   `requirements.yaml`: the next free id of its type (`FR`, `NFR`, `SR`, `CON`, `TR`), `status: draft`, `source`
   listing the speaker's id and `analysis/elicitation/<file>.md#L<n>` for each supporting line. An existing
   requirement the notes refine: edit it and add the new source lines, never a duplicate.
3. **Business rules** as `RULE-n` the same way (one rule each: conditions and outcome).
4. **Questions.** Everything unclear, contradicted or assumed: a `Q-n` with `ask` and `affects`. Two stakeholders
   wanting opposite things is a conflict: one question naming both positions and the stakeholder who decides. An
   existing open question the notes answer: `status: answered` with the `answer` and its line.
5. **Glossary.** New terms and meanings into Results and `analysis/glossary.md`.

Run `npx taigent validate --project <slug>` alone in its shell call and fix every issue until it exits 0.

Done when every line of the notes that states a need, rule or fact is cited by a candidate, a rule, a question or the
glossary, and validate exits 0.

## 3. Gate: elicitation confirmed

Offer the notes for playback: the participants confirm or correct them. When the user says they confirmed, set the
notes' status to `confirmed by <ids> on <day>` and add a `decisions` entry (`gate: elicitation`, `by` one confirming
stakeholder, `affects` the candidate ids). Corrections: edit the notes and the candidates they touch.

## 4. Report

In the user's language: the file, candidates added and changed (ids), rules, questions opened and answered (grouped by
whom to ask), conflicts, and the next step: another session, `taiga-ba-model` when flows, data or states need
drawing, or `taiga-ba-specify` to word the candidates.
