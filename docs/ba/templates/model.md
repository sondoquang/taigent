# Model — <name>

> Written by `taiga-ba-model`. One model per file; kind: context | process as-is | process to-be | use case | domain |
> state | decision table | sequence. Diagrams in Mermaid. Terms as in `glossary.md`.

- **Kind**:
- **Scope**: what part of the domain this model covers.
- **Sources**: stakeholder ids, elicitation note lines, documents.
- **Requirements it supports**: `FR-…`, `RULE-…`.

## Diagram

```mermaid
flowchart LR
  subgraph Member
    A[Open order history] --> B{Order still sold?}
  end
  subgraph System
    B -- yes --> C[Copy items to cart]
    B -- no --> D[Show replacement]
  end
```

## Notes

Steps, alternative and exception flows, actors' responsibilities, volumes and timings.

## Gaps and questions

What the model shows is missing or inconsistent, each a question (`Q-n`) or a new requirement (`draft`).
