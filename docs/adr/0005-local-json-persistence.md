# Store projects as local JSON files without authentication

> **Status:** Accepted for local atomic JSON persistence. The storage layout and document schema are amended by ADR-0011/ADR-0016 to v2 Practice Project bundles; legacy v1 directories remain untouched and invisible.

The MVP is a single-user local-first application. Project documents are validated with Pydantic and stored as `backend/data/projects/<uuid>/project.json` alongside `source.wav`, written atomically; there is no database, authentication, or cloud sync.

**Considered Options**: SQLite with an ORM would add migrations and transaction handling for a single local user. Filesystem JSON keeps the MVP inspectable and easy to export/import. If multi-user or concurrent editing is ever required, this decision should be revisited with a proper database and auth model.
