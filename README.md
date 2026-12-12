This is a simple server that serves as the backend for drawDB. It has 3 functions:

1. Send bug reports via email
2. Handle interfacing with the GitHub REST API
3. Store gists and diagrams in a local SQLite database by default

### Storage

The storage backend is pluggable and selected with `STORAGE_DRIVER`:

- `sqlite` (default): gists and diagrams are stored in a local SQLite database file. The location is configured with `SQLITE_FILE` (defaults to `./data/drawdb.sqlite`, created automatically). This requires Node.js >= 22.13 since it uses the built-in `node:sqlite` module.
- `github`: gists are stored in GitHub Gists and require `GITHUB_TOKEN`. Diagram storage is not available with this driver.

### Diagrams API

With the default `sqlite` driver, the diagrams the editor saves to the cloud (autosave and the "move to cloud" action) live in the same SQLite file:

- `GET /api/v1/diagrams` -> `{ diagrams: [{ id, name, database, updatedAt }] }`
- `GET /api/v1/diagrams/:id/schema` -> the diagram document (404 when unknown)
- `PUT /api/v1/diagrams/:id/schema` -> whole-document write (JSON body, up to 32 MB)
- `DELETE /api/v1/diagrams/:id` -> 204

Point the editor's `backendUrl` at this server. It replaces `drawdb/local-api/server.js`, which serves the same surface from JSON files and also defaults to port 5000, so only one of the two can run at a time. The `github` driver does not support these routes and answers `501`.

### Getting Started

Set up the environment variables by following `.env.sample`

```bash
git clone https://github.com/drawdb-io/drawdb-server.git
cd drawdb-server
npm install
npm start
```

### Docker Compose run in dev

```bash
docker compose up -d
```