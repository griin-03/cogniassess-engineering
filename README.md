# CogniAssess — Engineering Samples

Selected modules from **CogniAssess**, an exam authoring and assessment product built by **Le Thanh Tung**. This repository exposes a small, executable part of the engineering work while the application and production data remain private.

[Product demo](https://cna.io.vn/?demo=BaoVe_Cogni2026) · [Portfolio](https://tungledev.id.vn) · [GitHub](https://github.com/griin-03)

## What to inspect

| Module | Engineering decision |
| --- | --- |
| [Input guardrails](src/lib/exam-ai-guardrails.ts) | Normalize input and reject recognized direct/indirect instruction overrides, malformed requests and out-of-scope use before generation. |
| [Output validation](src/lib/exam-ai-validation.ts) | Require answer structure, teacher explanations and source citations; filter duplicates before persistence. |
| [Teacher support](src/lib/question-teacher-support.ts) | Keep teacher-facing hints and solutions in a separate structure. |
| [Curriculum policy](src/lib/subject-policy.ts) | Scope preparation/approval to active organizational units and prevent self-approval. |

```mermaid
flowchart LR
    A[Author request and source document] --> B[Input guardrails]
    B --> C[Generation boundary: private application]
    C --> D[Answer and citation validation]
    D --> E[Teacher review and persistence: private application]
    F[Role and curriculum policy] --> E
```

## Run locally

Node.js 20 or newer:

```sh
npm ci
npm test
npm run check
```

Tests use synthetic requests and exercise the actual exported modules. They do not contact an AI provider, start a database or load the private application. The Google SDK supplies the structured-output schema types and constants; no provider client is instantiated.

## Practical limits

- Regex rules recognize known patterns; they are one layer of defense and are not a guarantee against prompt injection.
- Citation verification accepts normalized substrings or at least 55% quote-token overlap with the cited chunk. It checks textual overlap, not semantic entailment or answer correctness. The `verified` field has that limited meaning.
- Jaccard matching is a deterministic duplicate heuristic, not an embedding-based semantic detector.
- This suite validates the published subset, not the entire product or a production safety pass rate.
- Routes, authentication, database adapters, question banks, student records, billing and deployment configuration are excluded.

See [SOURCE_SCOPE.md](SOURCE_SCOPE.md) for publication boundaries and adaptations.
