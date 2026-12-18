# Coding Standards

Review-time judgement calls that are easier to state in prose than enforce mechanically. Mechanical rules (lint, types, tests, hooks) live in `frontend/eslint.config.mjs`, `./scripts/check`, `./scripts/check-e2e`, and `.githooks/pre-commit`.

## Notation projection ownership

- Deterministic Project-to-notation logic belongs in `frontend/app/lib/alphatex.ts`: grid rounding, duration decomposition, alphaTab string-number conversion, and note matching for score interactions. Components consume these helpers rather than duplicating timing or string math.

## Score Surface theming and token scope

- Score renderer resources are read from semantic `--rt-score-*` tokens (no raw colors or theme-value branching) and refreshed when the root `data-theme` attribute changes.
- `score.*` tokens are for the Score Surface and score annotations; Inspector chrome uses accent/surface tokens.

## Omitted-note warning

- The Score Surface warning states how many positioned notes were omitted and that they remain in the Note List/Inspector; canonical Project data is never altered for display.

## Note presentation and helper ownership

- `FlagBadge` is the single renderer for Flag icon, label, color, and shape; rows and summaries compose it.
- Note helpers in `frontend/app/lib/notes.ts` are the single source for Flag predicates/counts and confidence formatting (`hasActiveFlags`, `countFlaggedNotes`, `confidencePercent`).
- Pitch names come from `midiToNoteName` in `frontend/app/lib/format.ts`.
- Flags remain server-derived. The client-side threshold check exists only to explain suppressed confirmed state and lives in `isDetectedBelowThreshold`.

## E2E score refresh helpers

- Shared e2e score helpers (`waitForScoreRendered`, `scoreMarkup`, `expectScoreRefreshed`, `expectScoreUnchanged`) live in `frontend/tests/e2e/support.ts`. Specs import them rather than copying markup polling or hard-coding `.at-surface`.
- Shared e2e project-fixture helpers (`uploadFixture`, `writePatchedProject`, `openProjectFromLibrary`, `replaceProjectNotes`) also live in `frontend/tests/e2e/support.ts`; specs import them rather than defining local copies.

## Magic values in timing and layout code

- `local/no-magic-numbers` enforces named constants for numeric literals outside uppercase constant initializers in components/stores and transport/notation/quantization helpers. Use existing shared constants such as `MS_PER_SECOND` and `SEEK_CONSTRAINT_EPSILON_MS` from `frontend/app/lib/transport.ts` (or define a descriptive module constant) instead of inline thresholds, time conversions, scroll margins, or keyboard step sizes. Zero and one are allowed for sentinels/counts except in relational comparisons, where they also need a named constant.

## Setting controls with derived metadata

- When a settings control submits a value plus derived metadata (for example Tempo `source`/confidence), an explicit edit that leaves the visible value unchanged still submits when the metadata changes. Do not short-circuit solely on visible-value equality; cover the unchanged-value case in tests.

## Scoped static-analysis suppressions

- Backend `# noqa` comments must name the rule code they suppress (for example `# noqa: V103`); bare `# noqa` is rejected by `./scripts/check`. Explain non-obvious suppressions in a nearby comment.

## Live design contract sync

- When implementing a component listed under Planned in `docs/design-system.md` §7 or changing Command Bar shell behavior, update §7 (move it to Implemented) and §5 current implementation status/responsive behavior in the same change. `scripts/check-design-contract` (run by `scripts/check`) enforces the mechanical slice: Command Bar components are named in §5, §7 Implemented entries have component files, and §7 Planned entries do not.
