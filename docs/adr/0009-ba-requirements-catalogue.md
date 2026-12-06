# The Business Analyst's work lives beside the backlog: a requirements catalogue traced to backlog keys

Taigent started at the PRD: whatever came before (who the stakeholders are, what they said, which requirements were agreed, by whom) stayed outside the repository, so a story on Taiga could not be traced back to the need it serves, and a change request could not be traced forward to the stories it touches. The BA's work now lives in `taiga/<slug>/`, beside `backlog.yaml`: a validated manifest `requirements.yaml` (stakeholders, requirements with stable typed ids, open questions, change requests, decisions) and Markdown artifacts under `analysis/` (brief, elicitation notes, models, specification, reviews, refinement, change assessments, UAT, release notes, evaluation). A requirement names the backlog keys that realise it (`trace`); the offline `taigent trace` reports the matrix, the gaps both ways and wording findings. Eleven `taiga-ba-*` skills run the workflow of `docs/ba/workflow.md`; they write repository files only and reach Taiga through `taiga-plan-backlog` → review → apply.

## Considered Options

- **Requirements inside `backlog.yaml`** (a `requirements:` field on stories, or requirements as items): rejected. The backlog manifest mirrors what Taiga holds and every field there is managed against Taiga; requirements are not Taiga items, and one requirement is realised by several stories (and one story by several requirements).
- **Generate the backlog from the catalogue** (the catalogue as the only source): rejected for now. Stories carry work-level detail (scenarios, tasks, adopted hand-made items) the catalogue does not, and the existing plan → review → apply chain, `adopt` and `pull` work on the backlog manifest.
- **Markdown only, no manifest**: rejected. Ids, references, approvals and trace keys need checking, and coverage needs computing; free text leaves both to the agent.
- **A `ba/<initiative>/` tree apart from `taiga/`**: rejected. The catalogue's trace keys belong to one project's backlog; one directory per project keeps them together and lets `taiga-upload-docs` publish the artifacts.

## Consequences

- `taigent validate` checks `requirements.yaml` with the other manifests, including that every trace key is in `backlog.yaml`; renaming a backlog key before apply means editing the trace too.
- Approvals and decisions carry the deciding stakeholder (`approved_by`, `decided_by`, `decisions[].by`), required by validation, so an approval cannot be recorded without naming who gave it; the skills record them only on the user's word that the stakeholder decided.
- The wording findings rest on the public INCOSE and IREB checklists, not on ISO/IEC/IEEE 29148, whose quality characteristics are not public (`docs/research/business-analysis-workflow.md` §1.2): Taigent claims no conformance to the standard.
- Coverage says nothing about delivery status: a covered requirement may have its stories still in New. Status stays on Taiga (`taiga-status-report`, `taigent metrics`).
