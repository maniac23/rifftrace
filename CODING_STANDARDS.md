# Coding Standards

Review-time judgement calls that are easier to state in prose than enforce mechanically. Mechanical rules (lint, types, tests, hooks) live in `frontend/eslint.config.mjs`, `./scripts/check`, `./scripts/check-e2e`, and `.githooks/pre-commit`.

## E2E practice helpers

- Shared e2e helpers (`startBackend`, `stopBackend`, `waitForHealth`, `makeWavBuffer`, `makeMidiBuffer`, `gpFixture`, `openImportDialog`, `importGuitarProProject`, `deleteProjectFromLibrary`) live in `frontend/tests/e2e/support.ts`. Specs import them rather than copying backend startup, health polling, fixture generation, fixture path resolution, dialog setup, composite import/commit flows, or project cleanup.
- Move a composite flow into `support.ts` as soon as two or more tests use it. Keep a helper spec-local only when a single test body uses it, or when the tests intentionally branch on preview warnings, encoding, limits, or injected failures that the shared helper does not model.
- Legacy v1 score refresh and editor fixture helpers were retired with the legacy editor under ADR-0016.

## Magic values in timing and layout code

- `local/no-magic-numbers` enforces named constants for numeric literals outside uppercase constant initializers in components/stores and transport/notation/quantization helpers. Use existing shared constants (or define a descriptive module constant) instead of inline thresholds, time conversions, scroll margins, or keyboard step sizes. Zero and one are allowed for sentinels/counts except in relational comparisons, where they also need a named constant.

## Scoped static-analysis suppressions

- Backend `# noqa` comments must name the rule code they suppress (for example `# noqa: V103`); bare `# noqa` is rejected by `./scripts/check`. Explain non-obvious suppressions in a nearby comment.

## Live design contract sync

- When implementing a component listed under Planned in `docs/design-system.md` §7 or changing Command Bar shell behavior, update §7 (move it to Implemented) and §5 current implementation status/responsive behavior in the same change. `scripts/check-design-contract` (run by `scripts/check`) enforces the mechanical slice: Command Bar components are named in §5, §7 Implemented entries have component files, §7 Planned entries do not, and every component file is accounted for as Implemented or retired.
