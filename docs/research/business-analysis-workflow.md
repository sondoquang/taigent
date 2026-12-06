# Research: Business analysis work, artifacts and quality criteria for a Taigent BA skill set

- Date: 2026-12-06.
- Conventions: `[n]` links to the numbered entry in **Sources** at the end; the text names the section, task or page in that source. `[INFERENCE]` marks a conclusion drawn from sources but not stated by them. `[NOT PUBLIC]` marks a detail owned by a source whose text could not be read. Section 8 is **synthesis**: a proposal, not a sourced claim.
- Scope: read-only research. Nothing was written to Taiga; no code, manifest or skill was changed.
- Why: Taigent will gain a Business Analyst (BA) feature, a set of agent skills plus one end-to-end workflow from first stakeholder contact to tickets on Taiga and the daily follow-up. This note is the evidence base for designing it.

---

## 1. Scope and sources

### 1.1 What was read

| Owner | Source | What it gave | Access |
|---|---|---|---|
| IIBA | BABOK Guide v3, KnowledgeHub table of contents [1] | The 6 knowledge areas (KAs), the 30 task names, the 50 technique names, the 5 perspectives | Table of contents public; page bodies are member-only. Each page's purpose statement is public as page metadata. |
| IIBA | BABOK Guide v3, task and technique purpose statements (pages under [1], e.g. [70]–[114]) | One-sentence purpose for every task and technique | Public (page metadata). |
| IIBA | *The Business Analysis Standard*, task cards v2.0 (2025), one PDF per KA [2]–[7] | For all 30 tasks: inputs, outputs, purpose, five frequently used techniques, typical stakeholders, notes on adaptive approaches | Public PDFs. The Standard keeps "the six knowledge areas and 30 business analysis task descriptions" of BABOK [8]. |
| IIBA / Agile Alliance | Agile Extension to the BABOK Guide v2: KnowledgeHub page summaries [13], [15]–[35] and the Agile Alliance page [14] | Three planning horizons, seven principles, the agile technique list with one-line purposes | Summaries public; full text member-only. |
| IIBA | BABOK 11.1 Agile Perspective [12] | One-line scope only | Body member-only. |
| ISO / IEC / IEEE | ISO/IEC/IEEE 29148:2018: catalogue page [40], Online Browsing Platform preview [41], IEEE SA page [42] | Scope, table of contents, all terms and definitions (clause 3), including BRS, StRS, SyRS, SRS and traceability matrix | Clauses 4–9 (conformance, concepts, processes, information items) are not public [41]. |
| INCOSE | *Guide to Writing Requirements* v4, summary sheet [43] | Characteristics C1–C15, rules R1–R42, attribute list A1–A49 with the minimum set | Public PDF. The site blocks scripted clients (Cloudflare); it opened in a browser. |
| IREB | CPRE Foundation Level syllabus 3.3.0 (2026-04-01) [44] | RE principles, work products, quality criteria, elicitation, conflict resolution, validation, process configuration, requirements management | Public PDF. |
| PMI | PMI-PBA Examination Content Outline [45] | 5 domains, 28 task statements, 40 knowledge and skill areas | Public PDF (©2013; PMI points to its site for the current version). |
| Scrum Guide authors | Scrum Guide 2020 [46] | Product Backlog refinement, Product Owner accountability, Definition of Done | Public. |
| ScrumPLoP | Scrum Patterns, "Definition of Ready" [47] | Ready criteria and the history of the term | Public. |
| Bill Wake | "INVEST in Good Stories, and SMART Tasks" (2003) [49] | INVEST | Public. |
| Mike Cohn | Mountain Goat Software, "User Stories" [50] | Story template, card/conversation/confirmation, pre-sprint questions | Public. |
| Jeff Patton | "The New User Story Backlog is a Map" (2008) [51] | Story mapping | Public. |
| Matt Wynne (Cucumber) | "Introducing Example Mapping" (2015) [52] | Example Mapping | Public. |
| Cucumber | Gherkin reference [53], "Writing better Gherkin" [54] | Gherkin keywords and rules | Public. |
| Agile Business Consortium | "What is MoSCoW Prioritization?" [55] | MoSCoW rules and effort split | Public. |
| Alberto Brandolini | eventstorming.com [56] | EventStorming formats | Public (site only). |
| Kano et al. | "Attractive quality and must-be quality", *Hinshitsu* 14(2), 1984, J-STAGE record [57] | Abstract only | Full paper needs a login. |
| Kanban Guide authors | The Kanban Guide (May 2025) [58] | Definition of Workflow, WIP control, flow metrics | Public. |
| IIBA | Global State of Business Analysis 2025, summary page [60] and findings blog [61]; IIBA blog posts on AI [62], [63] | Survey figures on AI; IIBA opinion pieces on AI | Summaries public; full report member-only. Blogs block scripted clients; read in a browser. |
| NIST | NIST AI 600-1, *Generative AI Profile* (2024) [64] | Defined GAI risks (confabulation, data privacy, human-AI configuration, information integrity, IP) | Public. |
| OWASP | Top 10 for LLM Applications 2025 [65]–[68] | Sensitive information disclosure, excessive agency, misinformation, and their mitigations | Public. |

### 1.2 What could not be accessed

- **BABOK Guide v3 full text** (IIBA KnowledgeHub, member-only). Not read: each task's *Elements* (.4), the complete technique and stakeholder lists per task, and the *Guidelines and Tools* beyond what the task cards repeat. The task cards themselves say "Refer to the BABOK Guide for the complete list of techniques" [2]–[7]. Task names in the cards differ slightly from BABOK v3: the cards say "Trace Requirements **and Designs**" where BABOK v3 says "Trace Requirements" [1], [4].
- **BABOK 10.10 Collaborative Games**: the public metadata of that page repeats the Business Rules Analysis text [107], so no purpose statement is available for it.
- **Agile Extension v2 full text** (Agile Alliance and IIBA members only) [14]. Only the page summaries were read.
- **ISO/IEC/IEEE 29148:2018 clauses 4–9.** The OBP preview ends after clause 3 ("Only informative sections of standards are publicly available") [41]. Not read: the characteristics of individual requirements and of requirement sets (in clause 5.2, "Requirements fundamentals"), the requirement attributes, the processes (clause 6), and the information-item outlines for BRS, StRS, SyRS and SRS (clauses 7–8). A revision (ISO/IEC/IEEE DIS 29148) is under development [40].
- **INCOSE Guide to Writing Requirements**, full guide (paid). Only the summary sheet [43] was read.
- **PMI, *The PMI Guide to Business Analysis* (2017)** (paid book). Not read. Only the public PMI-PBA content outline [45] was used.
- **IIBA Global State of Business Analysis 2025**, full report (member-only) [60]. Figures that circulate elsewhere, for example the share of BAs who use AI and for which tasks, could not be traced to an IIBA page and are not used.
- **Kano et al. 1984**, full paper (J-STAGE login) [57]. Only the abstract.
- **Brandolini, *Introducing EventStorming*** (Leanpub, paid). Only the site [56].
- **Cohn, *User Stories Applied*** and **Sutherland, *Scrum: The Art of Doing Twice the Work in Half the Time*** (books). Not read. The 2008 blog post by Richard Kronfält on the Definition of Ready, cited by [47], was not opened.
- **ISO/IEC 25010** (quality model that IREB recommends as an NFR checklist [44] §4.2). Not read.
- **Scripted access.** ISO, IEEE, INCOSE, xp123.com, jpattonassociates.com, agilebusiness.org and IIBA blog pages answer plain scripted HTTP clients with 403/406 (bot protection). All were read through a reader or a headless browser on 2026-12-06, and the links work in a normal browser.

---

## 2. BA work inventory

Inputs, outputs and techniques come from the IIBA task cards: the techniques are the five each card lists as "frequently used" [2]–[7]. Where a task has no BABOK counterpart, the row names the source that owns it. The page number is the page of the task card PDF.

### A. Initiation and strategy

| Task | BABOK KA / task | Typical inputs | Artifact produced | Techniques commonly used |
|---|---|---|---|---|
| Understand the business need and the current state | Strategy Analysis / 6.1 Analyze Current State [5] p.1 | Confirmed elicitation results; needs; organizational strategy; solution performance goals and measures; stakeholder analysis results | Current state description; business requirements | Benchmarking and market analysis; business capability analysis; document analysis; interviews; SWOT |
| Define the problem or opportunity and the solution scope statement | PMI-PBA Domain 1, Task 1 [45] (BABOK: 6.1, 6.4) | Business problem or opportunity | Solution scope statement; input to a business case | Problem and opportunity analysis techniques [45] |
| Define goals, objectives and potential value | Strategy Analysis / 6.2 Define Future State [5] p.2 | Business requirements; current state description; KPIs; organizational strategy | Future state description; business objectives; potential value | Acceptance and evaluation criteria; balanced scorecard; business cases; process modelling; prototyping |
| Assess risks of the change | Strategy Analysis / 6.3 Assess Risks [5] p.3 | Business objectives; confirmed elicitation results; potential value; prioritized requirements; identified risks | Risk analysis results | Brainstorming; decision analysis; financial analysis; risk analysis and management; root cause analysis |
| Choose the change strategy and the solution scope | Strategy Analysis / 6.4 Define Change Strategy [5] p.4 | Current and future state descriptions; risk analysis results; stakeholder engagement approach | Change strategy; solution scope | Business cases; business capability analysis; business model canvas; organizational modelling; scope modelling |
| Determine the value proposition and stakeholder values | PMI-PBA Domain 1, Tasks 2 and 5 [45] | Information from many sources | Value proposition; stakeholder values as a baseline for prioritizing requirements | Valuation and elicitation techniques [45] |

### B. Planning the BA approach and stakeholders

| Task | BABOK KA / task | Typical inputs | Artifact produced | Techniques commonly used |
|---|---|---|---|---|
| Plan the BA approach | Planning and Monitoring / 3.1 [2] p.1 | Needs | BA approach (activities, tasks, deliverables, timing) | Business cases; financial analysis; functional decomposition; item tracking; risk analysis and management |
| Identify stakeholders and plan engagement | 3.2 Plan Stakeholder Engagement [2] p.2; PMI-PBA D1 T4 [45] | Needs; BA approach | Stakeholder engagement approach: stakeholder list, roles and responsibilities, characteristics, collaboration and communication approach | Document analysis; interviews; organizational modelling; scope modelling; stakeholder list, map or personas |
| Define decision rights: reviews, change control, prioritization, approvals | 3.3 Plan BA Governance [2] p.3; PMI-PBA D2 T4 [45] | BA approach; stakeholder engagement approach | Governance approach: decision makers, change control, prioritization and approval process | Document analysis; interviews; organizational modelling; process modelling; workshops |
| Decide how BA information is stored, traced and versioned | 3.4 Plan BA Information Management [2] p.4; PMI-PBA D2 T2, T5 [45] | BA approach; stakeholder engagement approach; governance approach | Information management approach; traceability strategy; document control | Interviews; item tracking; lessons learned; mind mapping; process modelling |
| Define business metrics and acceptance criteria up front | PMI-PBA D2 T6 [45] | Business case; goals and objectives | Business metrics; acceptance criteria | Collaboration with stakeholders [45] |
| Assess and improve the BA work | 3.5 Identify BA Performance Improvements [2] p.5 | BA approach; performance objectives | BA performance assessment | Lessons learned; metrics and KPIs; process analysis; process modelling; root cause analysis |

### C. Elicitation

| Task | BABOK KA / task | Typical inputs | Artifact produced | Techniques commonly used |
|---|---|---|---|---|
| Prepare a session: scope, technique, logistics, participants | Elicitation and Collaboration / 4.1 [3] p.1 | Needs; stakeholder engagement approach | Elicitation activity plan | Brainstorming; document analysis; estimation; interviews; stakeholder list, map or personas |
| Run the session and capture outcomes | 4.2 Conduct Elicitation [3] p.2 | Elicitation activity plan | Elicitation results (unconfirmed) | Benchmarking and market analysis; document analysis; interviews; focus groups; workshops |
| Check results for errors, omissions, conflicts and ambiguity | 4.3 Confirm Elicitation Results [3] p.3 | Elicitation results (unconfirmed) | Elicitation results (confirmed) | Document analysis; interviews; reviews; workshops |
| Identify, analyse and resolve requirement conflicts, and record the decision | IREB CPRE FL §4.3 [44] (BABOK: 4.3, 4.5) | Conflicting stakeholder positions | Documented conflict resolution (decisions made) | Agreement; compromise; voting; overruling; definition of variants [44] |
| Communicate BA information to each audience | 4.4 Communicate BA Information [3] p.4 | BA information; stakeholder engagement approach | BA information (communicated) | Interviews; reviews; workshops |
| Keep stakeholders engaged | 4.5 Manage Stakeholder Collaboration [3] p.5 | BA performance assessment; stakeholder engagement approach | Stakeholder engagement | Collaborative games; lessons learned; risk analysis and management; stakeholder list, map or personas |

### D. Analysis and modelling

| Task | BABOK KA / task | Typical inputs | Artifact produced | Techniques commonly used |
|---|---|---|---|---|
| Analyse, synthesize and refine results into requirements and designs | Requirements Analysis and Design Definition (RADD) / 7.1 Specify and Model [6] p.1 | Elicitation results | Requirements and designs, specified and modelled "in the form of text, matrices, and diagrams" | Acceptance and evaluation criteria; data modelling; interface analysis; use cases and scenarios; user stories |
| Structure requirements so they form one coherent whole | 7.4 Define Requirements Architecture [6] p.4 | Information management approach; requirements; solution scope | Requirements architecture | Data modelling; functional decomposition; process modelling; scope modelling; workshops |
| Decompose and elaborate requirements; dependency, interface, data and process analysis | PMI-PBA D3 T2 [45] | Elicited requirements | Clarified product options and capabilities | Dependency analysis; interface analysis; data and process modelling [45] |
| Identify solution options (build, buy, combine) | 7.5 Define Design Options [6] p.5 | Requirements (validated, prioritized); change strategy; requirements architecture | Design options | Brainstorming; document analysis; mind mapping; root cause analysis; vendor assessment |
| Estimate value per option and recommend one | 7.6 Analyze Potential Value and Recommend Solution [6] p.6 | Design options; potential value | Solution recommendation | Acceptance and evaluation criteria; estimation; financial analysis; metrics and KPIs; risk analysis and management |

### E. Specification

| Task | BABOK KA / task | Typical inputs | Artifact produced | Techniques commonly used |
|---|---|---|---|---|
| Write requirements that are measurable and actionable | PMI-PBA D3 T6 [45] (BABOK 7.1) | Analysed requirements | Requirements specification with process (use cases, user stories), data and interface details | Use cases; user stories; data and interface specification [45] |
| Elaborate detailed metrics and acceptance criteria | PMI-PBA D3 T8 [45] (BABOK 10.1 [70]) | Requirements | Acceptance criteria per requirement | Measurement techniques [45]; Gherkin [53] |
| Choose the documentation structure (document, backlog, story map) | IREB CPRE FL §3.1.6, §3.6 [44] | Process configuration | Agreed set of work products, abstraction levels and levels of detail | Templates (phrase, form, document) [44] §3.3 |

### F. Verification, validation and sign-off

| Task | BABOK KA / task | Typical inputs | Artifact produced | Techniques commonly used |
|---|---|---|---|---|
| Check that specifications meet quality standards and are usable (verification) | RADD / 7.2 Verify [6] p.2 | Requirements and designs (specified and modelled) | Requirements and designs (verified) | Acceptance and evaluation criteria; item tracking; metrics and KPIs; reviews |
| Check that requirements align to business requirements and deliver value (validation) | RADD / 7.3 Validate [6] p.3 | Requirements and designs (specified and modelled); business objectives; future state; potential value | Requirements and designs (validated) | Acceptance and evaluation criteria; financial analysis; item tracking; metrics and KPIs; reviews |
| Obtain approval so work can continue | Life Cycle Management / 5.5 Approve [4] p.5; PMI-PBA D3 T5 [45] | Requirements (verified); designs; governance approach | Requirements and designs (approved); requirements baseline sign-off | Acceptance and evaluation criteria; decision analysis; item tracking; reviews; workshops |

### G. Backlog and handover to delivery

| Task | BABOK KA / task | Typical inputs | Artifact produced | Techniques commonly used |
|---|---|---|---|---|
| Rank requirements by value, urgency, dependencies and risk | 5.3 Prioritize [4] p.3; PMI-PBA D3 T3–T4 [45] | Requirements; designs; governance approach; requirements architecture; solution scope | Requirements (prioritized); accepted, deferred or rejected decisions; requirements baseline | Backlog management; decision analysis; estimation; prioritization; risk analysis and management |
| Create, order and make the Product Backlog transparent | Scrum Guide 2020, Product Owner [46] (BABOK 10.2 [71]) | Product Goal; prioritized requirements | Ordered Product Backlog items | Story mapping [51]; MoSCoW [55] |

### H. Change and traceability management

| Task | BABOK KA / task | Typical inputs | Artifact produced | Techniques commonly used |
|---|---|---|---|---|
| Trace requirements and designs across levels | 5.1 Trace [4] p.1; PMI-PBA D4 T1 [45] | Requirements; designs; information management approach | Requirements and designs (traced); status, sources and relationships recorded | Business rules analysis; functional decomposition; process modelling; scope modelling |
| Keep requirements accurate and reusable | 5.2 Maintain [4] p.2 | Requirements; designs; information management approach | Requirements and designs (maintained) | Business rules analysis; data flow diagrams; data modelling; use cases and scenarios; user stories |
| Assess proposed changes (impact analysis) | 5.4 Assess Changes [4] p.4; PMI-PBA D4 T5 [45] | Proposed change; requirements; designs; governance approach | Requirements and designs change assessment with a recommendation | Business rules analysis; decision analysis; document analysis; interviews; risk analysis and management |
| Update requirement status and report it | PMI-PBA D4 T3–T4 [45] | Traceability artifact | Status updates; status communication (issues, conflicts, changes, risks) | Reporting and communication techniques [45] |

### I. Delivery support: refinement, UAT, release

| Task | BABOK KA / task | Typical inputs | Artifact produced | Techniques commonly used |
|---|---|---|---|---|
| Refine backlog items until they can be done in one Sprint | Scrum Guide 2020, Product Backlog [46]; Agile Extension 7.1 [20] | Product Backlog | Items "ready for selection" with description, order and size | Story decomposition [24]; story elaboration [25]; Example Mapping [52]; relative estimation [32] |
| Validate test results against acceptance criteria | PMI-PBA D5 T1 [45] | Test results and evidence; acceptance criteria | Decision whether the solution satisfies the requirements | Validation techniques incl. given-when-then and UAT [45] (K&S 37) |
| Analyse and communicate gaps | PMI-PBA D5 T2 [45]; BABOK 8.3 [7] p.3 | Test results | Gap list | Quality assurance tools [45] |
| Obtain sign-off on the developed solution for deployment | PMI-PBA D5 T3 [45] | Gap list; test evidence | Solution sign-off | Decision-making techniques [45] |
| Communicate the release | BABOK 4.4 Communicate BA Information [3] p.4 | BA information | Release communication | Reviews; workshops |

### J. Solution evaluation

| Task | BABOK KA / task | Typical inputs | Artifact produced | Techniques commonly used |
|---|---|---|---|---|
| Define and collect performance measures | Solution Evaluation / 8.1 [7] p.1 | Implemented solution; business objectives | Solution performance measures | Acceptance and evaluation criteria; benchmarking; metrics and KPIs; non-functional requirements analysis; financial analysis |
| Analyse the measures against expected value | 8.2 [7] p.2 | Solution performance measures; potential value | Solution performance analysis | Acceptance and evaluation criteria; data mining; metrics and KPIs; observation; root cause analysis |
| Find limits inside the solution | 8.3 [7] p.3 | Implemented solution; performance analysis | Solution limitations (constraints and defects) | Acceptance and evaluation criteria; item tracking; lessons learned; risk analysis; root cause analysis |
| Find limits in the enterprise (culture, operations, structure) | 8.4 [7] p.4 | Implemented solution; current state; performance analysis | Enterprise limitations | Benchmarking; observation; process analysis; risk analysis; root cause analysis |
| Recommend actions to increase value | 8.5 [7] p.5; PMI-PBA D5 T4 [45] | Solution and enterprise limitations | Recommended actions (remove, improve, replace, retire, or take no action) | Decision analysis; financial analysis; prioritization; process analysis; risk analysis |

Notes on the inventory:

- BABOK defines business analysis as "the practice of enabling change in an enterprise by defining needs and recommending solutions that deliver value to stakeholders" [10]. Version 3 extends the scope beyond projects to agile development, business process management, business intelligence and business architecture [9].
- BABOK knowledge areas are "logically (but not sequentially) related tasks" [1] (Tasks page metadata); the phase order above is a reading order, not BABOK's.
- BABOK defines a business analyst as "any person who performs business analysis tasks described in the BABOK Guide, no matter their job title" [11]. IREB likewise treats Requirements Engineer as a role played by business analysts, product owners and others [44] §1.5.
- The task cards repeat for several tasks that the task also applies to adaptive work. Planning the BA approach is "repeat[ed] … during each iteration" [2] p.1. Approval is "a lightweight step for adaptive initiatives or a rigorous process for complex, predictive initiatives" [4] p.5. Prioritization "is an ongoing process" [4] p.3.

---

## 3. Artifacts

Minimum contents, as each source prescribes them. "Not prescribed" means none of the sources read gives a content list.

| Artifact | Minimum contents the sources prescribe | Sources |
|---|---|---|
| **Problem statement / solution scope statement** | Business problem or opportunity, analysed to produce a solution scope statement and input to a business case (PMI). Current state description and business requirements (BABOK 6.1). The future state names "new, removed, and modified components of the enterprise and the potential value expected" (6.2). Solution scope comes out of 6.4. | [45] D1 T1; [5] p.1, p.2, p.4 |
| **Business case** | "A justification for a course of action based on the benefits to be realized by using the proposed solution, as compared to the cost, effort, and other considerations to acquire and live with that solution." Section list `[NOT PUBLIC]` (BABOK 10.7 body). | [74] |
| **Stakeholder register** | IREB minimum fields: name; function (role); additional personal and contact data; temporal and spatial availability during the project; relevance; area and extent of expertise; goals and interests in the project. BABOK output "stakeholder engagement approach": stakeholder list, roles and responsibilities, main characteristics, collaboration and communication approach. Include indirect (impacted) stakeholders; use personas when individuals are unknown. | [44] §4.1; [2] p.2; [44] §2 Principle 2 |
| **RACI / roles and permissions** | PMI lists "role definition [RACI]" under stakeholder analysis but prescribes no columns. BABOK roles and permissions matrix: "identifying roles, associating these with solution activities, and then denoting authorities who can perform these activities". Governance approach: list of decision makers plus change control, prioritization and approval process. | [45] K&S 35; [97]; [2] p.3 |
| **BA plan (BA approach, requirements management plan)** | BABOK 3.1: overall method, which BA tasks, how and when they are performed, and which deliverables are produced. PMI D2 T3, requirements management plan: stakeholders, roles and responsibilities, communication protocols, and methods for eliciting, analysing, documenting, managing and approving requirements. Add the traceability strategy (D2 T2), change control methods (D2 T4) and document control (D2 T5). IREB: agree up front which work products, which abstraction levels, which level of detail, which representation. | [2] p.1; [45] D2; [44] §3.1.6 |
| **Elicitation notes** | BABOK 4.2 output: "unconfirmed elicited information captured in a format best suited to the elicitation activity used". 4.3 output: confirmed information, checked for "errors, omissions, conflicts, or ambiguity". PMI asks that captured requirements carry supporting details "(e.g., origin and rationale)". Conflict decisions must be documented. | [3] p.2–3; [45] D3 T1; [44] §4.3 |
| **Glossary** | Definitions of context-specific terms, everyday terms with a special meaning, abbreviations and acronyms. Synonyms marked; homonyms avoided or marked. Rules: managed centrally, maintained throughout, one owner (person or small group), uniform structure, agreed with stakeholders, accessible, mandatory, work products checked for glossary use. | [44] §3.5; [84] |
| **Business rules catalogue** | BABOK: rules "that shape day-to-day business behaviour and guide operational business decision making", identified, expressed, validated, refined and organized. PMI names the "rule catalog", decision tables and decision trees as tools. In Gherkin, a `Rule` is "one business rule", illustrated by one or more examples. Catalogue fields `[NOT PUBLIC]` (BABOK 10.9 body). | [75]; [45] K&S 3; [53] Rule |
| **Process models (as-is / to-be)** | A business process model "describes the sequential flow of work across defined tasks and activities". The as-is model supports 6.1 (baseline); the to-be model is a typical 6.2 technique. IREB: process models in UML activity diagrams or BPMN; include actions, control flow and who is responsible for each action; a non-standard notation needs a legend. | [93]; [5] p.1–2; [44] §3.4.1, §3.4.4 |
| **Context / scope model** | Scope models "describe the boundaries of control, change, a solution, or a need". IREB context model: the system, the actors in its context, and the interfaces (what information is exchanged). | [99]; [44] §3.4.2 |
| **Use cases** | BABOK: "interactions between the primary actor, the solution, and any secondary actors needed to achieve the primary actor's goal". IREB: written with form templates (citing Cockburn) or as UML activity diagrams. Template fields `[NOT PUBLIC]` in the sources read. | [104]; [44] §3.3, §3.4.2 |
| **User stories with acceptance criteria** | Template: "As a [type of user], I [need/want/am required] to [do something], so that [reason or benefit]" (Cohn). Card, conversation and confirmation (Jeffries, via Wake and Cohn). Acceptance criteria "may take the form of examples, rules, tests, or brief notes". The Agile Extension calls a story well written when, among other conditions, it meets INVEST. | [50]; [49]; [18] |
| **Non-functional requirements** | BABOK: quality attributes / quality of service requirements, which apply to process and people as well as systems. IREB: quality requirements and constraints; use ISO 25010 as a checklist and to quantify them; find constraints in technical, legal, organizational, cultural and environmental limits. Wake: operationalize NFRs as tests. INCOSE R34: measurable performance targets. | [89]; [44] §1.1, §4.2; [49]; [43] p.3 |
| **Data / domain model, data dictionary** | Data model: entities, attributes and relationships "to provide a common set of semantics". Data dictionary: standard definition of each data element. IREB: domain or class model as a UML class diagram (classes, attributes, relationships). | [78]; [77]; [44] §3.4.3 |
| **State model** | Entity life cycle: states and transitions; state machines specify events, transitions and actions. | [101]; [44] §3.4.5 |
| **BRS / StRS / SyRS / SRS** | ISO 29148 definitions. BRS: requirements of the business or mission (problem or opportunity definition, concepts, required conditions of solutions) and their relation to the external environment (3.1.4). StRS: requirements of the stakeholder (characteristics, context, concepts, constraints and priorities) and their relation to the external environment (3.1.29). SyRS: functions, performance, design constraints and other attributes for the system, its operational environments and external interfaces (3.1.33). SRS: essential requirements (functions, performance, design constraints and attributes) of the software and its external interfaces (3.1.27). The section outlines are in clause 8 `[NOT PUBLIC]`. IREB lists BRS, StRS, URS, SyRS and the vision document as common documents, and the product backlog, sprint backlog and story map as alternative structures. | [41] §3.1; [44] §3.6 |
| **Requirement attributes** (on every requirement or story) | INCOSE minimum set (marked with `*`): rationale; trace to parent; trace to source; allocation/budgeting; verification/validation success criteria, strategy, method and responsible organization; unique identifier; originator/author; owner; verification status; validation status; priority; criticality; risk. IREB: choose attributes by stakeholder information needs; 29148 lists the most relevant attributes (that list is `[NOT PUBLIC]`). | [43] p.7; [44] §6.5 |
| **Traceability matrix** | ISO 29148: "structured information artifact that links requirements to their higher level requirements or needs or to lower level implementation" (3.1.24). Traceability covers the upward derivation path and the downward allocation path (3.1.23). IREB: trace back to origin (stakeholders, documents, justifications), forward to later work products (e.g. test cases), and to dependent requirements; record it explicitly through unique IDs, as links, references, matrices, tables or graphs. PMI: capture status, sources and relationships, including dependencies. | [41] §3.1.23–3.1.24; [44] §6.6; [45] D4 T1 |
| **Change request log** | IREB: a change is a formal change request (linear approach, decided by a Change Control Board) or a new backlog item ordered by the product owner (iterative approach). BABOK 5.4 output: a change assessment with a recommendation on how to act. PMI D4 T5: assess impacts, dependencies and risks against the requirements baseline, under the change control plan. BABOK item tracking: "capture and assign responsibility for issues and stakeholder concerns". | [44] §6.7; [4] p.4; [45] D4 T5; [87] |
| **Baseline / configuration** | Baseline: "formally approved version of a configuration item … fixed at a specific time" (ISO 29148 3.1.3). IREB: a baseline is a stable, change-controlled configuration, used for release planning; version control needs a version number, a change history and a storage concept. | [41] §3.1.3; [44] §6.3–6.4 |
| **UAT plan and cases** | PMI: validate test results and evidence against the acceptance criteria; analyse and communicate gaps; obtain sign-off for deployment; validation tools include given-when-then acceptance criteria and UAT. Gherkin examples are "an executable specification of the system". No source read prescribes UAT plan sections. | [45] D5, K&S 37; [53] Example |
| **Release notes** | Not prescribed by any source read. Nearest: the Scrum Definition of Done gives "everyone a shared understanding of what work was completed as part of the Increment" [46], and BABOK 4.4 asks for information "presented in a useful format, using the right terminology and concepts" [3] p.4. | [46]; [3] p.4 |
| **Decision / open-question log** | Example Mapping red cards: "questions about scenarios where nobody in the conversation knows what the right outcome is", and assumptions. IREB: document conflict resolutions (decisions made). | [52]; [44] §4.3 |

---

## 4. Requirement quality criteria

### 4.1 ISO/IEC/IEEE 29148 and the public checklists that stand in for it

What is public about 29148:2018:

- It "defines the construct of a good requirement, provides attributes and characteristics of requirements" [42], in clause 5.2 "Requirements fundamentals" [41] (table of contents). The characteristic lists themselves are `[NOT PUBLIC]`.
- Definitions an agent can rely on [41] §3.1:
  - *requirement*: "statement which translates or expresses a need and its associated constraints and conditions"; Note 2: "an expression of one or more particular needs in a very specific, precise and unambiguous manner".
  - *requirements verification*: "confirmation by examination that requirements (individually and as a set) are well-formed".
  - *requirements validation*: "confirmation that requirements (individually and as a set) define the right system as intended by the stakeholders".
  - *derived requirement*: has a "parent" and a "child".
  - The document also defines the placeholders TBD, TBR and TBS (§3.2).

Two public checklists from bodies that own them can stand in for the non-public lists:

**INCOSE GtWR v4, characteristics of individual needs and requirements** [43] p.2:

- [ ] C1 Necessary: needed to satisfy a lifecycle concept, need, source or higher-level requirement.
- [ ] C2 Appropriate: intent and detail match the level of the entity it refers to.
- [ ] C3 Unambiguous: can be interpreted in only one way by every intended audience.
- [ ] C4 Complete: sufficiently describes the capability, characteristic, constraint, conditions or quality factor.
- [ ] C5 Singular: states a single capability, characteristic, constraint or quality factor.
- [ ] C6 Feasible: can be realized within constraints (cost, schedule, technical, legal, ethical, safety) with acceptable risk.
- [ ] C7 Verifiable: worded so that its realization can be verified to the approving authority's satisfaction.
- [ ] C8 Correct: accurately represents the need, source or higher-level requirement it came from.
- [ ] C9 Conforming: follows the approved pattern and style guide.

**INCOSE characteristics of sets** [43] p.2:

- [ ] C10 Complete: stands alone at its level of abstraction.
- [ ] C11 Consistent: items are unique, do not conflict or overlap, use homogeneous units, and use terms consistent with the glossary and data dictionary.
- [ ] C12 Feasible.
- [ ] C13 Comprehensible: clear what is expected of the entity.
- [ ] C14 Able to be validated: it can be shown that the set leads to the goals, objectives and stakeholder expectations.
- [ ] C15 Correct.

`[INFERENCE]` The INCOSE names C1–C14 probably coincide with the 29148:2018 lists, because INCOSE's guide is written for the same systems-engineering community; this could not be checked against the standard text. A licensed copy is needed before Taigent claims "ISO 29148 conformance".

**IREB CPRE FL** [44] §3.8. Version 3.3.0 says these criteria are recommended, not exhaustive. They apply in proportion to a requirement's value. Adequacy and understandability matter most.

- Single requirement: [ ] adequate (true and agreed stakeholder need) [ ] necessary [ ] unambiguous [ ] complete (self-contained) [ ] understandable [ ] verifiable.
- Work product with several requirements: [ ] consistent [ ] non-redundant [ ] complete (no known relevant requirement missing) [ ] modifiable [ ] traceable [ ] conformant.

**Wording lint an agent can run on any requirement text** (IREB [44] §3.2; INCOSE rules [43] p.3):

- [ ] No incomplete descriptions, unspecific nouns, incomplete conditions or incomplete comparisons (IREB).
- [ ] Passive voice, universal quantifiers ("all", "never") and nominalizations only with care (IREB). Active voice with the responsible entity as subject (R2).
- [ ] Every term is defined in the glossary or data dictionary (R4, R36).
- [ ] No vague terms such as "some", "several", "about", "approximate", or vague adjectives such as "flexible", "adequate", "efficient", "reasonable" (R7).
- [ ] No escape clauses such as "where possible", "as appropriate", "if necessary" (R8).
- [ ] No open-ended clauses such as "including but not limited to", "etc." (R9).
- [ ] One thought per sentence; no combinators "and/or/unless/but" joining requirements (R18, R19).
- [ ] No unachievable absolutes such as 100 % availability, "always", "never" (R26).
- [ ] Conditions stated explicitly (R27, R28).
- [ ] Solution-free unless there is a rationale for constraining the design (R31).
- [ ] "each" instead of "all/any/both" (R32).
- [ ] Quantities have units and ranges; performance is measurable (R6, R33, R34).
- [ ] No indefinite temporal words such as "eventually", "before", "after", "instantaneous" (R35).
- [ ] Each requirement expressed once and only once (R30).

### 4.2 INVEST (owner: Bill Wake, 2003)

Wake developed the acronym; Mike Cohn gave feedback [49]. The Agile Extension uses INVEST as one condition of a well-written story [18]. Checklist from [49]:

- [ ] **Independent**: does not overlap in concept with other stories; can be scheduled in any order (not always achievable).
- [ ] **Negotiable**: captures the essence, not the details; not "an explicit contract for features".
- [ ] **Valuable**: valuable to the customer; split vertically through the layers, not by layer.
- [ ] **Estimable**: understood well enough to estimate; if not, split off a time-boxed spike.
- [ ] **Small**: "at most a few person-weeks" (some teams: a few person-days).
- [ ] **Testable**: "I understand what I want well enough that I could write a test for it"; NFRs operationalized as tests.

Cohn's questions before a story enters a sprint [50] add:
- [ ] who benefits;
- [ ] what outcome it supports and why now;
- [ ] it was not split only by technical layer;
- [ ] it leaves room for design;
- [ ] the team knows what must be true for it to be complete.

### 4.3 Definition of Ready: who owns the term

- The **Scrum Guide 2020 does not define a Definition of Ready.** It says only that items "that can be Done by the Scrum Team within one Sprint are deemed ready for selection in a Sprint Planning event", usually after refinement [46] (Product Backlog). By contrast the Definition of Done is a formal Scrum commitment [46].
- The most authoritative public text is the Scrum Patterns pattern "Definition of Ready" (alias "Ready-Ready") [47]. It credits Richard Kronfält (2008) with the first formal description and cites Jeff Sutherland's "Be Ready to be Done". **No standards body owns the term; it is a team working agreement.**
- Pattern criteria [47]. Each item, before the Developers take it as a candidate in Sprint Planning:
  - [ ] is immediately actionable by the team;
  - [ ] has value;
  - [ ] has been discussed by the Product Owner and the Developers;
  - [ ] has been estimated by the Developers;
  - [ ] is testable, and the Product Owner has specified tests for it;
  - [ ] has been sized appropriately ("Small Items").
  - Consider adding criteria about external dependencies.
- The pattern adds that the backlog is "Ready" when enough items at its top meet these criteria to fill a Sprint, and that not every item needs to be Ready [47].
- Example Mapping ends with a thumb vote on whether a story "is ready to pull into development" [52].

### 4.4 Acceptance criteria and Gherkin

Rules from the owner (Cucumber) [53], [54] and Example Mapping [52]:

- [ ] A `.feature` file starts with `Feature:` and contains exactly one Feature. The description may list business rules ("general acceptance criteria") [53].
- [ ] A `Rule` represents one business rule and groups the examples that illustrate it [53].
- [ ] An `Example`/`Scenario` is a concrete example that illustrates a rule. Recommended length: 3–5 steps [53].
- [ ] `Given` puts the system in a known state, usually in the past, with no user interaction [53].
- [ ] `When` is one event or action, by a person or another system [53].
- [ ] `Then` checks an outcome observable to the user or external system (report, UI, message), "not a behaviour deeply buried inside the system (like a record in a database)" [53].
- [ ] No two steps whose text differs only by keyword; use precise domain language, e.g. "my account has a balance of £430" [53].
- [ ] The scenario describes *what*, not *how*. Test: "Will this wording need to change if the implementation does?" [54]. Prefer the declarative style; "Imagine it's 1922" [53], [54].
- [ ] Repeated `Given` steps move to a `Background` [53].
- [ ] If the outcome (Then) is unclear, it is a question, not an example (red card) [52].
- [ ] Many rules on one story means: split it. Many open questions means: not ready [52].
- BABOK frames acceptance criteria as "the requirements, outcomes, or conditions that must be met in order for a solution to be considered acceptable to key stakeholders" [70]. The Agile Extension's BDD technique focuses on "the intended customer behaviour" [21].
- DSDM allows different MoSCoW priorities for different acceptance criteria of one requirement ("Should within four hours, Must within 24 hours") [55].

---

## 5. Techniques catalogue

"When to use" is the source's own purpose statement, shortened. BABOK techniques are 10.x [1]; Agile Extension techniques are 7.x.

### Initiation and strategy

| Technique | When to use | Source |
|---|---|---|
| Business cases | Justify a course of action: benefits vs. cost and effort | [74] |
| SWOT analysis | Assess the organization's overall internal and external state | [103] |
| Business capability analysis | Scope and plan with a shared view of outcomes, strategy alignment and a prioritization filter | [73] |
| Business model canvas | Describe how the enterprise creates, delivers and captures value | [115] |
| Benchmarking and market analysis | Compare operations to improve them and customer value | [113] |
| Root cause analysis | Correct a problem at its origin, not its effects | [98] |
| Risk analysis and management | Identify, analyse and treat uncertainties that could reduce value | [96] |
| Scope modelling | Draw the boundaries of control, change, solution or need | [99] |
| Visioning (AE 7.24) | State the initiative's desired outcome concisely | [28] |
| Impact mapping (AE 7.3) | Align stakeholders with organizational goals and customer value | [27] |
| Product roadmap (AE 7.10) | Communicate direction and progress toward the vision | [29] |
| EventStorming | Explore a whole line of business, a new business model or service, or design event-driven software, in a cross-discipline workshop | [56] |

### Planning and stakeholders

| Technique | When to use | Source |
|---|---|---|
| Stakeholder list, map or personas | Identify who is affected by or shares the need | [100] |
| Personas (AE 7.7) | Build shared understanding of the customer when individuals are unknown | [34]; [44] §4.1 |
| Organizational modelling | Show how the organization or unit is structured | [117] |
| Roles and permissions matrix | Assign which roles may perform which activities | [97] |
| Item tracking | Capture and assign issues and stakeholder concerns | [87] |
| Lessons learned | Record successes, failures and recommendations for later phases | [108] |

### Elicitation

| Technique | When to use | Source |
|---|---|---|
| Interviews | Ask a person or group systematic questions and record answers | [86] |
| Workshops | Focused, time-boxed session with key stakeholders for scoping, elicitation, modelling, etc. | [106] |
| Document analysis | Elicit from existing materials about the business or its assets | [81] |
| Observation (job shadowing) | See the work as it is actually performed | [90] |
| Focus groups | Elicit opinions on a product or opportunity in an interactive group | [82] |
| Survey or questionnaire | Reach many stakeholders and analyse their answers | [102] |
| Brainstorming | Produce many ideas and derive themes | [72] |
| Prototyping | Give an early model of the result; IREB adds wireframes, mock-ups and native prototypes for clarifying and validating | [94]; [44] §3.7 |
| Kano analysis (AE 7.5) | Find which characteristics differentiate and drive satisfaction. Kano: attractive, must-be and one-dimensional quality; IREB: delighters, satisfiers, dissatisfiers | [22]; [57]; [44] §4.2 |
| IREB technique families | Gathering techniques (questioning, collaboration, observation, artifact-based) find satisfiers and dissatisfiers; design and idea-generating techniques find delighters; combine several | [44] §4.2 |
| Conflict resolution | Agreement, compromise, voting, overruling, definition of variants; helpers: consider-all-facts, plus-minus-interesting, decision matrix | [44] §4.3 |

### Analysis and modelling

| Technique | When to use | Source |
|---|---|---|
| Process modelling | Sequential flow of work across tasks (as-is, to-be) | [93] |
| Process analysis | Assess a process's efficiency and effectiveness | [92] |
| Business rules analysis | Identify and organize the rules behind daily decisions | [75] |
| Decision modelling | Show how repeatable decisions are made | [80] |
| Data modelling / data dictionary | Common semantics for entities and attributes; standard data element definitions | [78]; [77] |
| Concept modelling / glossary | Organize the business vocabulary; define key terms | [76]; [84] |
| State modelling | Life cycle of an entity | [101] |
| Functional decomposition | Break processes, systems or deliverables into analysable parts | [83] |
| Interface analysis | Where, what, why, when, how and for whom information is exchanged | [85] |
| Data flow diagrams / sequence diagrams | Data sources, processing and stores; interactions in a scenario | [111]; [112] |
| Value stream mapping (AE 7.23) | Fact-based time series of the activities that deliver a product or service | [36] |

### Specification

| Technique | When to use | Source |
|---|---|---|
| User stories | Capture a stakeholder need in short, simple form | [105]; [50] |
| Job stories (AE 7.4) | Express a backlog item as a job to be done by a stakeholder | [37] |
| Use cases and scenarios | Primary actor's goal and the interactions to reach it | [104] |
| Acceptance and evaluation criteria | Conditions for the solution to be acceptable | [70] |
| Non-functional requirements analysis | Quality attributes, for system, process and people | [89] |
| Phrase, form and document templates | Predefined structure for a requirement, a use case or a whole specification (watch for form-filling over content) | [44] §3.3 |

### Verification, validation and sign-off

| Technique | When to use | Source |
|---|---|---|
| Reviews | Walkthroughs, inspections and other reviews of BA work products | [95]; [44] §4.4 |
| Exploratory validation | Prototyping, alpha/beta testing, A/B testing, MVP | [44] §4.4; [33] |
| Decision analysis | Value of alternative outcomes under uncertainty | [79] |
| Metrics and KPIs | Measure progress toward a goal | [88] |

### Backlog and handover

| Technique | When to use | Source |
|---|---|---|
| Story mapping | Lay stories out by user activity (backbone) and priority (ribs); slice releases; find gaps in a flat backlog | [51]; [26] |
| MoSCoW | Fixed-time delivery: Must (minimum usable subset) ≤ ~60 % of effort, Could ~20 %, Won't recorded to keep scope | [55] |
| Prioritization | Rank by value, risk, difficulty or other criteria | [91] |
| Backlog management | Manage work items when the volume exceeds capacity | [71] |
| Estimation / relative estimation | Forecast cost and effort; size backlog items relative to past work | [109]; [32] |

### Delivery support

| Technique | When to use | Source |
|---|---|---|
| Backlog refinement (AE 7.1) | Give items enough detail for the team to complete an iteration | [20] |
| Story decomposition / elaboration (AE 7.18, 7.19) | Right-size stories; define design and acceptance criteria as needed | [24]; [25] |
| Example Mapping | 25-minute conversation per story: rules, examples, questions, new stories | [52] |
| Behaviour Driven Development (AE 7.2) | Focus on intended customer behaviour, improve communication | [21] |
| Spikes (AE 7.16) | Time-box research to learn the effort an item needs | [23] |
| Reviews (AE 7.15) | Demonstrate an increment to get feedback | [30] |
| Retrospectives (AE 7.14) | Improve the process | [35] |

### Solution evaluation

| Technique | When to use | Source |
|---|---|---|
| Metrics and KPIs | Quantify progress | [88] |
| Data mining | Find patterns in data to improve decisions | [114] |
| Financial analysis | Understand the financial side of an investment or solution | [110] |
| Balanced scorecard | Manage performance across a business model, structure or process | [116] |

---

## 6. Agile BA in Scrum and Kanban

### 6.1 What the owners say

- **Who owns the backlog.** The Product Owner is accountable for Product Backlog management: the Product Goal, creating and communicating items, ordering them, and keeping the backlog transparent. "The Product Owner may do the above work or may delegate the responsibility to others. Regardless, the Product Owner remains accountable." [46]. `[INFERENCE]` A BA in a Scrum team does backlog work under that delegation; ordering decisions stay with the PO.
- **Refinement** is "the act of breaking down and further defining Product Backlog items into smaller more precise items … an ongoing activity to add details, such as a description, order, and size". The Developers who will do the work size the items [46]. Scrum has no refinement event. During the Sprint "the Product Backlog is refined as needed" and "scope may be clarified and renegotiated with the Product Owner" [46].
- **Sprint Planning, topic two**: items may be refined while being selected [46].
- **Sprint Review**: stakeholders see the increment, and "the Product Backlog may also be adjusted to meet new opportunities" [46]. This is where feedback turns into new or changed items.
- **Definition of Done**: an item that does not meet it "cannot be released or even presented at the Sprint Review" [46]. An increment may be delivered before the Review; the Review "should never be considered a gate to releasing value" [46].
- **Agile Extension horizons.** Strategy, Initiative and Delivery, each with its own planning time frame and feedback loop [13]. Each has a purpose:
  - Strategy informs decisions on business goals [15].
  - Initiative informs decisions on solution options, features, priorities and lifespan [16].
  - Delivery informs decisions on delivering the solution [17], with "very short-term" planning [19].
- **Agile Extension principles** [14]: See the Whole; Think as a Customer; Analyze to Determine What is Valuable; Get Real Using Examples; Understand What is Doable; Stimulate Collaboration and Continuous Improvement; Avoid Waste.
- **IREB on process choice** [44] §5.2–5.3:
  - Iterative RE fits when requirements emerge, stakeholders are available for short feedback loops, and there are more than one or two iterations.
  - Linear RE fits contracts, regulators or stakeholders who know their requirements up front.
  - The "participatory" configuration (iterative, explorative, customer-specific) uses a product backlog with user stories and prototypes.
  - On change: "in a more iterative approach, the product owner includes the change in the product backlog and prioritizes the new item accordingly"; in a linear one a Change Control Board decides [44] §6.7.
- **Kanban** has no sprint and no refinement event. It requires a Definition of Workflow with defined start and finish points, states, WIP control, explicit policies for how items flow, and a service level expectation. Work is pulled only when "there is a clear signal that there is capacity". The four mandatory flow metrics are WIP, throughput, work item age and cycle time [58].
- At portfolio level the Agile Extension uses **Portfolio Kanban** to manage strategic initiatives through visible WIP, decision criteria and feedback loops [31].
- **MoSCoW per time frame.** A requirement can carry three priorities: project, increment and timebox. In a timebox most requirements are Won't Have [55].
- **Example Mapping cadence**: "every other day … pick one story and give it 25 minutes" [52].
- **Story map as planning wall**: stories for the next iteration are marked on the map; the map stays up for the big picture [51].

### 6.2 Mapping BA work onto Scrum and Kanban

| BA work (section 2) | Scrum | Kanban |
|---|---|---|
| Strategy (A), planning (B) | Before the first Sprint, then revisited when the Product Goal changes [46]. BA approach re-planned each iteration [2] p.1. | Before the board starts. Policies, DoW and SLE are part of the plan [58]. |
| Elicitation (C) | Continuous; feeds refinement. Sprint Review is a fixed elicitation point with stakeholders [46]. | Continuous; an "upstream" or "analysis" state on the board `[INFERENCE]`. |
| Analysis and specification (D, E) | Just in time, in refinement, for items near the top [46], [50]. | Just in time, when an item approaches the start point `[INFERENCE]`. |
| Verification against DoR (F) | Before Sprint Planning; the pattern's "Ready gate" [47]. | An explicit policy for entering "started" `[INFERENCE]` from the DoW policies [58]. |
| Validation and approval (F) | Lightweight; via the PO and the Sprint Review [4] p.5, [6] p.3. | Via explicit policies and replenishment decisions `[INFERENCE]`. |
| Prioritization (G) | The PO orders the backlog [46]. | Selection when WIP allows [58]. |
| Change (H) | A new backlog item ordered by the PO [44] §6.7. During the Sprint, no change that endangers the Sprint Goal [46]. | A new item. Policies decide whether it may jump the queue `[INFERENCE]`. |
| UAT and release (I) | Inside the Sprint, against the DoD; release can happen before the Review [46]. | Per item, at the finish point [58]. |
| Evaluation (J) | Sprint Review plus post-release measures [46], [7]. | Flow metrics plus solution measures [58], [7]. |

### 6.3 Up front vs. just in time

| Up front (once per initiative, revisited when the goal changes) | Just in time (per item, close to delivery) |
|---|---|
| Problem statement, objectives, potential value, solution scope [5] | Story elaboration and acceptance criteria [25], [50] |
| Stakeholder register and governance (who decides) [2] | Example Mapping and questions per story [52] |
| BA approach and work-product agreement [2], [44] §3.1.6 | Splitting to sprint size [46], [24] |
| Glossary seed, context model, story map backbone [44] §3.5, [51] | DoR check before planning [47] |
| Key NFRs and constraints, because they cut across stories [89], [44] §4.2 | UAT cases from the acceptance criteria [45] D5 |
| Prioritization scheme agreed (e.g. MoSCoW boundaries agreed "before the requirements are captured") [55] | Change assessment per request [4] p.4 |

Patton's argument for doing part of this up front: a flat backlog is "a bag of context-free mulch". The map's backbone gives the whole system at a glance and reveals missing stories [51].

---

## 7. AI assistance

### 7.1 Status of the sources

| Source | Kind | Use here |
|---|---|---|
| NIST AI 600-1 [64] | US government profile of the AI RMF. Voluntary guidance, not a certifiable standard. | Risk definitions |
| OWASP Top 10 for LLM Applications 2025 [65]–[68] | Community security guidance | Risks and mitigations |
| IIBA Global State of BA 2025 [60], [61] | Survey (2,380+ respondents, 171 countries) | Adoption sentiment |
| IIBA "Business Analysis for Artificial Intelligence" [62] | IIBA Corner essay by IIBA senior advisors: **opinion** | Framing (AI4BA vs. BA4AI) |
| IIBA blog "Are You an AI-Ready Business Analyst?" [63] | Blog; carries an explicit disclaimer that it may not reflect IIBA's views: **opinion** | Example use cases |
| BABOK, Scrum Guide, PMI-PBA, IREB [1]–[7], [44]–[46] | Standards / guides that predate the AI question | Who decides (accountability) |

No standard read assigns any BA task to an AI. Statements below about what AI "can do well" are either quoted from the opinion sources or marked `[INFERENCE]`.

### 7.2 What the sources say

- 74 % of GSBA 2025 respondents expect, or report, a positive impact of AI on their careers, up from 63 %. Human skills such as communication, problem-solving and adaptability are rated "more important than ever" [60], [61].
- IIBA's advisors argue that the important question is how business analysis shapes AI adoption (BA4AI), not only how AI speeds up BA work (AI4BA) [62] (opinion).
- Example uses listed in [63] (opinion):
  - meeting notes with follow-ups;
  - extracting information from large documents;
  - turning an elicitation transcript into a list of requirements;
  - a first draft of a Business Requirements Document.
  - The same post says practitioners must cultivate "critical thinking to assess the accuracy of AI-generated results".
- **Confabulation**: "confidently stated but erroneous or false content". Outputs can include "confabulated logic or citations" [64] §2, §2.2.
- **Human-AI configuration**: automation bias and over-reliance. Automation bias "can exacerbate other risks of GAI, such as risks of confabulation" [64] §2.7.
- **Data privacy** [64] §2.4 and **intellectual property** [64] §2 item 10: leakage of personal or sensitive data; "eased exposure of trade secrets".
- OWASP LLM02, sensitive information disclosure. Confidential business data can leak through outputs. Mitigations: sanitization, least-privilege access, restricted data sources, user education. System-prompt restrictions "may not always be honored" [65].
- OWASP LLM06, excessive agency. Root causes: excessive functionality, permissions or autonomy. Mitigations [66]:
  - minimal extensions and permissions;
  - "require user approval": human-in-the-loop for high-impact actions;
  - authorization enforced in downstream systems, not by the LLM.
- OWASP LLM09, misinformation and overreliance. Mitigations: retrieval from trusted sources, cross-verification and human oversight, automatic validation, clear labelling of AI-generated content [67].
- Accountability stays with named humans:
  - the Product Owner remains accountable for the backlog and its order, even when the work is delegated [46];
  - approval happens through the governance approach's decision makers [2] p.3, [4] p.5;
  - PMI requires stakeholder sign-off on the requirements baseline and on the solution [45] D3 T5, D5 T3.

### 7.3 Per phase

| Phase | AI agent can do well (`[INFERENCE]` unless cited) | Must stay a human decision | Risks → mitigations |
|---|---|---|---|
| Initiation and strategy | Draft the problem statement, SWOT and current-state summary from supplied documents; list candidate objectives and KPIs | Whether to start the initiative; objectives; solution scope; business case acceptance [5], [45] D1 | Confabulated market or benchmark facts [64] §2.2 → only cite supplied or retrieved sources; flag uncited claims [67] |
| Planning, stakeholders | Draft the stakeholder register from org charts and documents; propose a RACI and a BA approach | Who is a stakeholder and who decides (governance) [2] p.2–3 | Personal data in registers [64] §2.4, [65] → minimize fields to IREB's list [44] §4.1; keep local |
| Elicitation | Prepare question sets per stakeholder; turn transcripts into notes, requirement candidates and open questions [63] | Running the conversation; confirming results with stakeholders [3] p.3; resolving conflicts (overruling, voting) [44] §4.3 | Invented or lost statements → every candidate traces to a transcript line; stakeholder confirmation gate [3] p.3; confidential transcripts → LLM02 controls [65] |
| Analysis and modelling | Draft glossary, rules catalogue, process and data models; spot inconsistencies between them | Which model is the agreed truth; design option choice [6] p.5–6 | Plausible but wrong rules [64] §2.2 → rules link to a source; red-card questions instead of guesses [52] |
| Specification | Draft stories, AC in Gherkin, NFRs; split stories; lint against INVEST, INCOSE and Gherkin rules | Acceptance of the wording by the PO and stakeholders | Overreliance on fluent text [64] §2.7 → automated lint plus human review [67] |
| Verification, validation, sign-off | Run the verification checklist (section 4); produce a findings table | Validation (is it the right system) and approval [6] p.3, [4] p.5, [45] D3 T5 | Rubber-stamping AI output (automation bias) [64] §2.7 → reviewer sees findings and diffs, not just "pass" |
| Backlog and handover | Propose an order or MoSCoW split with rationale; generate the manifest | Ordering the backlog [46]; MoSCoW Musts justified by the business [55] | Excessive agency when writing to Taiga [66] → plan → review → apply, with a human approving apply |
| Change and traceability | Impact analysis from the trace matrix; draft the change assessment | Accept, defer or reject the change [4] p.4, [44] §6.7 | Missed impacts → explicit trace links [44] §6.6; list what was not traced |
| Delivery support | Prepare refinement packs, Example Maps, UAT cases from AC, release-note drafts from done tickets | DoR thumb vote [52]; UAT pass/fail and solution sign-off [45] D5 | Wrong status claims → read the status from Taiga, never infer it |
| Solution evaluation | Compute measures from exported data; draft limitation lists | Recommended actions and their funding [7] p.5 | Misread data [64] §2.2 → show the query and data source |

---

## 8. Implications for a skill set (synthesis, not sourced)

Everything in this section is a proposal derived from sections 2–7. Repo facts come from `CLAUDE.md` and the skill names in `.agents/skills/`.

### 8.1 Design rules

1. **One artifact store per initiative**: `ba/<initiative-slug>/`, Markdown plus YAML in git, so review uses the same diff and PR path as the backlog manifests. Every requirement-like item gets a stable ID and the INCOSE minimum attributes in a light form (section 3): `id`, `source` (trace to a stakeholder, transcript or document), `parent`, `rationale`, `priority`, `owner`, `status`, `verification` (AC or test).
2. **Taiga writes stay where they are.** BA skills never write to Taiga. They produce or update the manifest through the existing `prd-to-taiga` / `taiga-plan-backlog` path, then `taiga-review-backlog` and `taiga-apply-backlog`. This follows the repo rule that writes go only through the `taigent` CLI and MCP is read/report/comment only (`CLAUDE.md`, Taiga conventions). It is also the OWASP LLM06 mitigation.
3. **Every claim the agent writes points to its source**, or is a red-card question. No silent assumptions.
4. **Human gates are explicit files** (`decisions.yaml` entries with who, when, what was approved). A skill whose gate is not passed refuses to hand off.
5. **Scrum or Kanban is a project property.** It changes when the just-in-time skills run (refinement before Sprint Planning vs. before the start column), not what they produce.

### 8.2 Proposed skills (11 plus a router)

| # | Skill | Covers (section 2) | Reads | Writes | Completion criterion | Human gate after |
|---|---|---|---|---|---|---|
| 0 | `ba` (router) | Picks the next skill from the initiative's state | `ba/<slug>/state.yaml`, `decisions.yaml` | `state.yaml` | Names the next skill and the missing input | none |
| 1 | `ba-initiate` | A: 6.1, 6.2, 6.3, 6.4; PMI D1 | Brief, emails, existing docs | `problem.md` (problem, current state, objectives with KPIs, potential value, risks, solution scope in/out), `glossary.md` (seed) | Each objective is measurable; scope has explicit Out items; each fact cites a source | **G1** Sponsor approves problem and scope |
| 2 | `ba-plan` | B: 3.1–3.4; PMI D2 | `problem.md`, org info | `stakeholders.yaml` (IREB fields plus influence/interest), `raci.yaml`, `ba-plan.md` (process: Scrum, Kanban or linear; work products; governance: who approves, who orders, change route; DoR/DoD draft) | Every stakeholder role has a decision owner; approver for G3–G8 named | **G2** PO/sponsor approves governance |
| 3 | `ba-elicit` | C: 4.1–4.3, IREB §4.3 | `stakeholders.yaml`, `ba-plan.md`, transcripts or notes | `elicitation/<date>-<who>.md` (agenda, questions, then notes with line-referenced candidates), `questions.yaml` (open questions, conflicts, assumptions) | Each candidate requirement traces to a note line; each conflict has an owner | **G3** Participants confirm notes (playback) |
| 4 | `ba-model` | D: 7.1, 7.4; techniques 10.9, 10.15, 10.35, 10.41 | Confirmed notes, `glossary.md` | `glossary.md`, `rules.yaml`, `process/<name>.md` (as-is/to-be, Mermaid), `domain-model.md`, `context.md`, `story-map.md` (backbone, ribs, release slices) | Models consistent with glossary; every rule has a source; story map has a walking-skeleton slice | none (feeds 5) |
| 5 | `ba-specify` | E: 7.1; PMI D3 T6, T8 | Models, notes, `questions.yaml` | `requirements.yaml` (epics, stories with AC in Gherkin or rules+examples, NFRs with measures, constraints), optional `brs.md`/`srs.md` rendered from it when a contract needs a document | Every story has persona, value and AC; every NFR measurable; no TBD without a question ID | none (feeds 6) |
| 6 | `ba-verify` | F: 7.2 | `requirements.yaml`, `glossary.md` | `review/verification.md`: findings table by ID, from the section 4 checklists (INCOSE/IREB, wording lint, INVEST, Gherkin, glossary use, trace gaps) | Zero blocking findings, or each one waived with a reason | none (feeds 7) |
| 7 | `ba-validate-approve` | F: 7.3, 5.5; PMI D3 T5 | Verified requirements, `problem.md` | `review/validation-pack.md` (walkthrough by objective → stories), `decisions.yaml` (baseline ID, approver, date), `baseline/<id>/` snapshot | Each objective is covered by at least one story; each Must ties to an objective | **G4** PO/sponsor approves the requirements baseline |
| 8 | Backlog hand-off (existing `prd-to-taiga` → `taiga-plan-backlog` → `taiga-review-backlog` → `taiga-apply-backlog`) | G: 5.3; Scrum PO | Baseline `requirements.yaml`, `story-map.md` | Taiga manifest under `taiga/`, `review.yaml` | `taigent validate` passes; review comments resolved | **G5** Human approves `apply` (existing rule) |
| 9 | `ba-refine` | I: refinement; AE 7.1, 7.18, 7.19; Example Mapping; DoR | Top-N items (Taiga, read-only), `requirements.yaml`, `questions.yaml` | `refinement/<date>.md` (example map per story, splits, DoR result per item); manifest updates through skill 8 | Each item meets the project's DoR, or has open red cards with owners | **G6** Team thumb vote / PO accepts ready items |
| 10 | `ba-change` | H: 5.1, 5.2, 5.4; PMI D4 | Change request (chat, comment, email), `requirements.yaml`, trace links, Taiga state (read) | `changes.yaml` (CR ID, requester, description, impact list by ID, effort/risk, recommendation), updated requirements and trace after the decision | Every impacted ID listed, or stated as not traced; recommendation given | **G7** PO (Scrum/Kanban) or CCB (linear) decides; then skill 8 applies |
| 11 | `ba-uat-release` | I: PMI D5 T1–T3; 4.4 | Done stories (Taiga, read), their AC | `uat/<release>/plan.md`, `uat/<release>/*.feature` or case tables, `uat/<release>/results.md`, `release-notes/<release>.md` | Each story in the release has cases; results recorded; gaps become CRs or bugs | **G8** Business sign-off / go-live decision |
| 12 | `ba-evaluate` | J: 8.1–8.5 | KPIs from `problem.md`, exported data, feedback | `evaluation/<period>.md` (measure vs. target, limitations, recommended actions) | Each objective has a measured value or a reason why not | Sponsor decides actions (feeds 1 or 10) |

Status and daily follow-up stay with the existing `taiga-status-report`, `taiga-my-tickets`, `taiga-dashboard` and `taiga-update-ticket`. `ba-change` and `ba-refine` read their output instead of duplicating it.

### 8.3 End-to-end workflow

```text
ba-initiate ──G1──▶ ba-plan ──G2──▶ ba-elicit ──G3──▶ ba-model ──▶ ba-specify ──▶ ba-verify
                                       ▲                                              │
                                       │ (questions.yaml loops back)                  ▼
                                       └────────────────────────────── ba-validate-approve ──G4──▶
  prd-to-taiga → taiga-plan-backlog → taiga-review-backlog ──G5──▶ taiga-apply-backlog
                                                   │
      ┌──────────── delivery loop (per Sprint, or continuous for Kanban) ───────────┐
      │ ba-refine ──G6──▶ team builds ──▶ ba-uat-release ──G8──▶ release            │
      │     ▲                                   │                                   │
      │     └──── ba-change ◀──G7── requests from Review / UAT / stakeholders ◀─────┘
      └─ daily: taiga-my-tickets / taiga-status-report / taiga-update-ticket
release ──▶ ba-evaluate ──▶ (new initiative → ba-initiate, or change → ba-change)
```

### 8.4 Gate summary

| Gate | Who (from `stakeholders.yaml` / governance) | Evidence the agent must show |
|---|---|---|
| G1 problem and scope | Sponsor | `problem.md` with sources; In/Out scope |
| G2 governance | Sponsor + PO | RACI; named approvers for G3–G8; DoR/DoD drafts |
| G3 elicitation confirmed | Session participants | Notes with candidates and open questions |
| G4 requirements baseline | PO / sponsor | Verification findings resolved; objective → story coverage |
| G5 apply to Taiga | Human running `apply` (existing) | `taigent plan` output; review comments resolved |
| G6 ready for sprint / start | Team + PO | Example maps; DoR per item |
| G7 change decision | PO or CCB | Impact list by ID; recommendation |
| G8 UAT sign-off / release | Business owner | Case results per story; open gaps |

### 8.5 Open points for the design

- Whether `ba-verify` becomes part of the existing `taiga-review-backlog` instead of a new skill. They share the INVEST and Gherkin checks; the difference is that `ba-verify` runs before the manifest exists.
- Whether `requirements.yaml` is the Taiga manifest itself or a richer source the manifest is generated from. The manifest has no field for source, rationale or trace today; `docs/research/ticket-preview-review.md` notes that only `key` and `subject` are required.
- ISO 29148 wording in skill text should cite INCOSE and IREB, which are public, until someone checks the standard's clause 5.2 against a licensed copy (section 1.2).

---

## Sources

[1]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/
[2]: https://www.iiba.org/contentassets/5ce9ef21a3a74fe6a0022db85ad70e34/all-task-cards-business-analysis-planning-and-monitoring.pdf
[3]: https://www.iiba.org/contentassets/c7acae5a90d447dea6c0567a393b9028/all-task-cards-elicitation-and-collaboration.pdf
[4]: https://www.iiba.org/contentassets/7d0078edc4b842649ce8f91f1155268f/all-task-cards-req-and-designs-life-cycle-mgmt.pdf
[5]: https://www.iiba.org/contentassets/f610413c42c24d839edc0547399d3a44/all-task-cards-strategy-analysis.pdf
[6]: https://www.iiba.org/contentassets/be4de45e850d4d30b78e8c4d7ca0c967/all-task-cards-req-analysis-and-design-def.pdf
[7]: https://www.iiba.org/contentassets/4f55f935d21a4075a66cab84ed5684b4/all-task-cards-solution-evaluation.pdf
[8]: https://www.iiba.org/career-resources/a-business-analysis-professionals-foundation-for-success/the-foundation-for-effective-business-analysis/
[9]: https://www.iiba.org/career-resources/a-business-analysis-professionals-foundation-for-success/babok/
[10]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/1-Introduction/1-2-what-is-business-analysis/
[11]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/1-Introduction/1-3-who-is-a-business-analyst/
[12]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/11-perspectives/11-1-the-agile-perspective/
[13]: https://www.iiba.org/knowledgehub/agile-extension/3-analysis-at-multiple-horizons/
[14]: https://agilealliance.org/agile-extension-to-the-babok-guide/
[15]: https://www.iiba.org/knowledgehub/agile-extension/4-strategy-horizon/4-1-purpose/
[16]: https://www.iiba.org/knowledgehub/agile-extension/5-initiative-horizon/5-1-purpose/
[17]: https://www.iiba.org/knowledgehub/agile-extension/6-delivery-horizon/6-1-purpose/
[18]: https://www.iiba.org/knowledgehub/agile-extension/6-delivery-horizon/6-3-elements/
[19]: https://www.iiba.org/knowledgehub/agile-extension/6-delivery-horizon/6-4-time-frames/
[20]: https://www.iiba.org/knowledgehub/agile-extension/7-techniques/7-1-backlog-refinement/
[21]: https://www.iiba.org/knowledgehub/agile-extension/7-techniques/7-2-behaviour-driven-development/
[22]: https://www.iiba.org/knowledgehub/agile-extension/7-techniques/7.5-kano-analysis
[23]: https://www.iiba.org/knowledgehub/agile-extension/7-techniques/7-16-spikes/
[24]: https://www.iiba.org/knowledgehub/agile-extension/7-techniques/7-18-story-decomposition/
[25]: https://www.iiba.org/knowledgehub/agile-extension/7-techniques/7-19-story-elaboration/
[26]: https://www.iiba.org/knowledgehub/agile-extension/7-techniques/7-20-story-mapping/
[27]: https://www.iiba.org/knowledgehub/agile-extension/7-techniques/7-3-impact-mapping/
[28]: https://www.iiba.org/knowledgehub/agile-extension/7-techniques/7-24-visioning/
[29]: https://www.iiba.org/knowledgehub/agile-extension/7-techniques/7-10-product-roadmap/
[30]: https://www.iiba.org/knowledgehub/agile-extension/7-techniques/7-15-reviews/
[31]: https://www.iiba.org/knowledgehub/agile-extension/7-techniques/7-9-portfolio-kanban/
[32]: https://www.iiba.org/knowledgehub/agile-extension/7-techniques/7-13-relative-estimation/
[33]: https://www.iiba.org/knowledgehub/agile-extension/7-techniques/7-6-minimal-viable-product/
[34]: https://www.iiba.org/knowledgehub/agile-extension/7-techniques/7-7-personas/
[35]: https://www.iiba.org/knowledgehub/agile-extension/7-techniques/7-14-retrospectives/
[36]: https://www.iiba.org/knowledgehub/agile-extension/7-techniques/7-23-value-stream-mapping/
[37]: https://www.iiba.org/knowledgehub/agile-extension/7-techniques/7-4-job-stories/
[40]: https://www.iso.org/standard/72089.html
[41]: https://www.iso.org/obp/ui/#iso:std:iso-iec-ieee:29148:ed-2:v1:en
[42]: https://standards.ieee.org/ieee/29148/6937/
[43]: https://www.incose.org/wp-content/uploads/legacy/working-groups/requirements-wg/guidetowritingrequirements/incose_rwg_gtwr_v4_summary_sheet.pdf
[44]: https://hub.ireb.org/media/pages/resources/cpre-foundation-level-syllabus/9c084b1cfd-1787039954/cpre_foundationlevel_syllabus_en_v.3.3.0.pdf
[45]: https://www.pmi.org/-/media/pmi/documents/public/pdf/certifications/professional-business-analysis-exam-outline.pdf
[46]: https://scrumguides.org/scrum-guide.html
[47]: http://scrumbook.org/value-stream/product-backlog/definition-of-ready.html
[49]: https://xp123.com/invest-in-good-stories-and-smart-tasks/
[50]: https://www.mountaingoatsoftware.com/agile/user-stories
[51]: https://jpattonassociates.com/the-new-backlog/
[52]: https://cucumber.io/blog/bdd/example-mapping-introduction/
[53]: https://cucumber.io/docs/gherkin/reference/
[54]: https://cucumber.io/docs/bdd/better-gherkin/
[55]: https://www.agilebusiness.org/resource/what-is-moscow-prioritization/
[56]: https://www.eventstorming.com/
[57]: https://www.jstage.jst.go.jp/article/quality/14/2/14_KJ00002952366/_article/-char/ja/
[58]: https://kanbanguides.org/the-kanban-guide/
[60]: https://www.iiba.org/career-resources/the-global-state-of-business-analysis/the-global-state-of-business-analysis-reports-and-surveys/the-global-state-of-business-analysis-2025/
[61]: https://www.iiba.org/business-analysis-blogs/top-5-findings-from-the-2025-global-state-of-business-analysis-report/
[62]: https://www.iiba.org/iiba-the-corner/business-analysis-for-artificial-intelligence/
[63]: https://www.iiba.org/business-analysis-blogs/are-you-an-ai-ready-business-analyst/
[64]: https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.600-1.pdf
[65]: https://genai.owasp.org/llmrisk/llm022025-sensitive-information-disclosure/
[66]: https://genai.owasp.org/llmrisk/llm062025-excessive-agency/
[67]: https://genai.owasp.org/llmrisk/llm092025-misinformation/
[68]: https://genai.owasp.org/llm-top-10/
[70]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-1-acceptance-and-evaluation-criteria/
[71]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-2-backlog-management/
[72]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-5-brainstorming/
[73]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-6-business-capability-analysis/
[74]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-7-business-cases/
[75]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-9-business-rules-analysis/
[76]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-11-concept-modelling/
[77]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-12-data-dictionary/
[78]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-15-data-modelling/
[79]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-16-decision-analysis/
[80]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-17-decision-modelling/
[81]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-18-document-analysis/
[82]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-21-focus-groups/
[83]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-22-functional-decomposition/
[84]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-23-glossary/
[85]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-24-interface-analysis/
[86]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-25-interviews/
[87]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-26-item-tracking/
[88]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-28-metrics-and-key-performance-indicators-kpis/
[89]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-30-non-functional-requirements-analysis/
[90]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-31-observation/
[91]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-33-prioritization/
[92]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-34-process-analysis/
[93]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-35-process-modelling/
[94]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-36-prototyping/
[95]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-37-reviews/
[96]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-38-risk-analysis-and-management/
[97]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-39-roles-and-permissions-matrix/
[98]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-40-root-cause-analysis/
[99]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-41-scope-modelling/
[100]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-43-stakeholder--list-map-or-personas/
[101]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-44-state-modelling/
[102]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-45-survey-or-questionnaire/
[103]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-46-swot-analysis/
[104]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-47-use-cases-and-scenarios/
[105]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-48-user-stories/
[106]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-50-workshops/
[107]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-10-collaborative-games/
[108]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-27-lessons-learned/
[109]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-19-estimation/
[110]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-20-financial-analysis/
[111]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-13-data-flow-diagrams/
[112]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-42-sequence-diagrams/
[113]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-4-benchmarking-and-market-analysis/
[114]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-14-data-mining/
[115]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-8-business-model-canvas/
[116]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-3-balanced-scorecard/
[117]: https://www.iiba.org/knowledgehub/business-analysis-body-of-knowledge-babok-guide/10-techniques/10-32-organizational-modelling/
