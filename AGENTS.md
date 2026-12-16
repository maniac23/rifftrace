## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues (`maniac23/rifftrace`) via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default triage labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.

### Contracts

Before implementing or reviewing API, persistence, audio, or UI work, read the relevant contracts in `docs/`: `api.md`, `data-model.md`, `architecture.md`, `product-spec.md`, `design-system.md`, and matching `docs/adr/` records. Review-time judgement calls live in `CODING_STANDARDS.md`.

For UI or component work, read `docs/design-system.md` in full before editing — especially layout (§5), component inventory (§7), Inspector motion (§9), and icon sizes (§11).

`docs/design-system.md` and `docs/product-spec.md` are the live production contracts. Root `DESIGN.md` and `PRODUCT.md` are historical seed documents; `prototype-design-record.md` and `prototype-notes.md` are historical prototype context, not production requirements.
