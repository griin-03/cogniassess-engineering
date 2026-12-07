# Source scope

Snapshot prepared on 7 December 2026 from the local CogniAssess application.

The four modules in `src/lib/` are copied from the application. The only source adaptation is replacing the Next.js `@/lib/question-teacher-support` import with a relative import so the policy module runs independently.

`tests/authoring.test.cjs`, package metadata and this documentation were added for this public extraction. Its synthetic fixtures cover accepted/rejected authoring, source references, duplicates, explanations, answer formats and review separation. The loader is adapted from the application's offline test helper.

No private Git history, environment file, key list, browser cookie, exam dataset, user record, production schema, web route, operational report or deployment script is included. This repository is an engineering sample, not a redistributable copy of the complete product.
