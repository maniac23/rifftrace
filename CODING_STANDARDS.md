# Coding Standards

Review-time judgement calls that are easier to state in prose than enforce mechanically. Mechanical rules (lint, types, tests, hooks) live in `frontend/eslint.config.mjs`, `./scripts/check`, `./scripts/check-e2e`, and `.githooks/pre-commit`.

## Notation projection ownership

- Deterministic Project-to-notation logic belongs in `frontend/app/lib/alphatex.ts`: grid rounding, duration decomposition, alphaTab string-number conversion, and note matching for score interactions. Components consume these helpers rather than duplicating timing or string math.

## Score Surface theming and token scope

- Score renderer resources are read from semantic `--rt-score-*` tokens (no raw colors or theme-value branching) and refreshed when the root `data-theme` attribute changes.
- `score.*` tokens are for the Score Surface and score annotations; Inspector chrome uses accent/surface tokens.

## Omitted-note warning

- The Score Surface warning states how many positioned notes were omitted and that they remain in the Note List/Inspector; canonical Project data is never altered for display.
