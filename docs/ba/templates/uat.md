# UAT — <release or Sprint>

> Written by `taiga-ba-uat`. Cases come from each story's Gherkin scenarios, plus boundary and negative cases from the
> business rules. Results are what the testers report; pass / fail is never inferred.

## Plan

- **Scope**: stories of the release (key, Taiga ref, status on Taiga), requirements they realise.
- **Testers**: stakeholder ids, roles.
- **Environment and data**: where, which accounts, which test data.
- **Entry criteria**: stories in Ready for test or Done on Taiga, environment ready, data loaded.
- **Exit criteria**: every case run; no open blocking defect; open minor defects accepted by the business owner.
- **Schedule**:

## Cases

| Case | Story | Requirement | Scenario / rule | Steps (Given / When / Then) | Expected | Result (pass / fail / blocked / not run) | Tester | Date | Defect |
|---|---|---|---|---|---|---|---|---|---|
| UAT-1 | AUTH-LOGIN #42 | FR-1 | Valid login | | | not run | | | |

## Defects and gaps

| Defect | Case | Severity | Backlog issue key | Taiga ref | Status |
|---|---|---|---|---|---|

A gap (the solution does what was asked, but the business needs something else) is a change request, not a defect.

## Sign-off

<signed off / refused> by SH-… on <YYYY-MM-DD> (`D-n`, gate `signoff`), with the open defects accepted.
