## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues (`maniac23/rifftrace`) via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default triage labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.

### Repository map

Key backend/frontend paths and e2e fixture locations: `docs/agents/repo-map.md`. Update it in the same change whenever you add, rename, or retire a significant source/component/engine/test file, or introduce a new navigation seam or contract pointer.

### Verification

When hooks are enabled (`git config core.hooksPath .githooks`), `.githooks/pre-commit` runs both `./scripts/check` and `./scripts/check-e2e` on commit. Use targeted checks while iterating, then stage and commit so the hook is the single full verification pass: do not run `./scripts/check` or `./scripts/check-e2e` manually before committing. This override applies even when another workflow asks for a full check before finishing. Run those full scripts manually only when commit hooks are unavailable or the user explicitly asks for them.

### Contracts

Before implementing or reviewing v2 practice, API, persistence, audio, or UI work, read `GLOSSARY.md` and the relevant ADR-0011–0016 records in `docs/adr/`. `docs/design-system.md` remains live for design tokens, accessibility, and the active component inventory; legacy editor sections are retired by ADR-0016. `docs/api.md`, `docs/data-model.md`, `docs/architecture.md`, and `docs/product-spec.md` are live v2 Practice Project contracts. Review-time judgement calls live in `CODING_STANDARDS.md`.

For UI or component work, read `docs/design-system.md` in full before editing — especially layout (§5), token architecture and base-control anatomy (§6), component inventory (§7), accessibility (§8), Inspector motion (§9), palette (§10), and icon sizes (§11).

Root `DESIGN.md` and `PRODUCT.md` are historical seed documents; `prototype-design-record.md` and `prototype-notes.md` are historical prototype context, not production requirements.
