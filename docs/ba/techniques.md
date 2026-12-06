# BA techniques: which one when

The techniques the `taiga-ba-*` skills reach for, by phase, with when to use each. BABOK numbers are 10.x, Agile
Extension 7.x; sources in [`docs/research/business-analysis-workflow.md`](../research/business-analysis-workflow.md) §5.
Pick the fewest that answer the question in front of you; name the technique in the artifact.

## Initiation and strategy (`taiga-ba-discover`)

| Technique | Use it to |
|---|---|
| Root cause analysis (5 whys, fishbone) | find the problem behind the request before writing objectives |
| Scope modelling / context diagram | draw what is inside the solution, what is outside, and who exchanges what with it |
| SWOT, benchmarking | assess the current state against competitors or internal targets |
| Business case | weigh benefits against cost, effort and risk when the start is not yet decided |
| Business model canvas, capability analysis | see how the business creates value and which capabilities change |
| Visioning, impact mapping (AE) | align stakeholders on the outcome, then on who must change behaviour for it |
| Risk analysis | list what could reduce the value, with likelihood, impact and response |
| Stakeholder map (power / interest), personas | decide whom to manage closely, keep satisfied, keep informed, monitor |
| RACI / roles and permissions | name who is Responsible, Accountable, Consulted, Informed for each gate and work product |

## Elicitation (`taiga-ba-elicit`)

| Technique | Use it to |
|---|---|
| Interview | go deep with one person or role; prepare open questions, then probe with "why", "what if", "how often" |
| Workshop | settle scope or flows with several stakeholders in one time-boxed session |
| Document analysis | mine existing forms, reports, regulations, legacy screens before asking people |
| Observation (job shadowing) | see the work as done, not as described; finds the workarounds |
| Survey / questionnaire | reach many users with closed questions; follow up the surprises by interview |
| Focus group | test reactions to a product idea in a group |
| Prototyping (wireframe, mock-up) | make an abstract need concrete and validate it early |
| Brainstorming | generate many options, then group them |
| Kano analysis | sort features into must-be, one-dimensional and attractive (delighters) |
| Conflict resolution | settle opposing needs by agreement, compromise, voting, overruling or variants; record the decision (`D-n`) |

Satisfiers and dissatisfiers come from questioning and observation; delighters from creativity techniques. Combine.

## Analysis and modelling (`taiga-ba-model`)

| Technique | Use it to | Mermaid |
|---|---|---|
| Process modelling (as-is, to-be) | show the flow of work, who does each step, decisions and exceptions | `flowchart` with swimlane subgraphs |
| Use cases and scenarios | describe the actor's goal, main flow and alternative flows | prose + `sequenceDiagram` |
| Data modelling / data dictionary | fix entities, attributes, relationships and their definitions | `erDiagram` |
| State modelling | show an entity's life cycle: states, events, guards | `stateDiagram-v2` |
| Business rules analysis | list the rules behind decisions, each with a source | rules table |
| Decision modelling (decision table) | make a multi-condition rule complete: every combination has an outcome | table |
| Functional decomposition | break a capability into parts small enough to specify | `flowchart TD` tree |
| Interface analysis | list what is exchanged with each external system: data, direction, frequency, format | table |
| Sequence / data flow diagram | show interactions or data movement in one scenario | `sequenceDiagram`, `flowchart` |
| EventStorming | explore a whole domain fast with domain experts: events, commands, actors, policies | `flowchart LR` timeline |

## Specification (`taiga-ba-specify`)

| Technique | Use it to |
|---|---|
| User stories | capture a need as "As a … I want to … so that …" (`docs/taiga/conventions.md` §6.1) |
| Acceptance criteria / Gherkin | state the conditions of acceptance as concrete examples |
| Use case specification | specify complex interactions the stories split across |
| Non-functional requirements analysis | quantify quality attributes with ISO 25010 as a checklist |
| Phrase templates | "When <condition>, the <system> shall <action> <object> <constraint>": one shape for every `FR` |

## Verification and validation (`taiga-ba-check-requirements`)

| Technique | Use it to |
|---|---|
| Review (walkthrough, inspection) | have stakeholders and the team read the work products against a checklist |
| Perspective-based reading | read as a tester, a developer, a user in turn |
| Prototype walkthrough | validate the requirements with the people who will use the result |
| Traceability analysis | find requirements without a source, without a backlog item, stories without a requirement (`taigent trace`) |

## Prioritisation and backlog (`taiga-ba-prioritize`, `taiga-ba-to-backlog`)

| Technique | Use it to |
|---|---|
| MoSCoW | split a fixed-time scope: Musts at most ~60 % of the effort, Coulds ~20 %, Won't recorded; agree the boundaries before capturing requirements |
| Value / effort (or WSJF) | rank by value and urgency over size |
| Kano | protect must-be qualities, then add delighters |
| Dependency analysis | order what blocks what |
| Story mapping | lay stories under user activities (backbone) and slice releases; a walking skeleton first |
| Relative estimation | let the team size stories against past work |

## Delivery (`taiga-ba-refine`, `taiga-ba-change-request`, `taiga-ba-uat`)

| Technique | Use it to |
|---|---|
| Example Mapping | 25 minutes per story: yellow story, blue rules, green examples, red questions; thumb vote on readiness |
| Story splitting | by workflow step, business rule, data variation, happy / unhappy path, interface, operation (CRUD); never by layer |
| Spike | time-box research when a story cannot be estimated |
| Impact analysis | follow the trace from a changed requirement to backlog items and their state on Taiga |
| UAT from scenarios | turn each Gherkin scenario into a case; add boundary and negative cases from the rules |
| Metrics and KPIs | measure the solution against the objectives after release |
| Retrospective, lessons learned | improve the BA approach for the next iteration |
