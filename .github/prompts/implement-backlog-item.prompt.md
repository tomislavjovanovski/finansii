---
description: Implement one backlog item end-to-end following FINANSII rules
mode: agent
---
Implement backlog item `${input:item:e.g. E1-T3}` from `docs/ROADMAP.md`.

1. Read the item, its dependencies and acceptance criteria, plus the relevant `docs/*.md` and `.github/instructions/*`.
2. State a short plan; confirm dependencies are marked done in `docs/IMPLEMENTATION_STATUS.md`.
3. Implement only this item. Write tests alongside the code (synthetic data only).
4. Run type-check, lint and the relevant tests; fix failures.
5. Update affected docs and `docs/IMPLEMENTATION_STATUS.md` with what was verified and how.
6. Report: changes, test evidence, remaining risks. Do not start the next item.
