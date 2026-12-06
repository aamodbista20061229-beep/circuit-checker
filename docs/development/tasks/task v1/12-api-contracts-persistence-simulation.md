
## 6. Verification Details
- `docker compose exec -T backend pytest -v`: **87 passed, 1 warning**.
- `docker compose exec -T backend alembic upgrade head`: succeeded when run manually.
- Workspace authorization (`POST /api/v1/workspaces` + `GET /api/v1/projects` with `X-Workspace-Token`) survived `docker compose up -d --force-recreate backend`.
- Project, revision, and simulation persistence across container recreation was not separately verified.

## 7. Known Limitations
- Frontend IndexedDB storage for workspace credentials remains for a later integration task (Task 14).
- Automatic migration execution on container startup is outstanding (F12-01).
- Concurrent revision conflict handling needs improvement to translate DB conflicts into HTTP 409 (F12-02).
- AC simulation API tests and ngspice verification-failure API tests remain outstanding (F12-03).

