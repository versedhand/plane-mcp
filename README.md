# plane-mcp

Lean MCP server for [Plane CE](https://plane.so) — direct PostgreSQL access for AI agents.

8 tools, ~1600 token schema footprint. Compare to the official Plane MCP server's 96 tools / ~25,000 tokens.

## Architecture

- **Reads** go direct to PostgreSQL (fast, no API overhead)
- **Mutations** go through Plane's REST API (triggers email notifications, activity logs, webhooks)
- **Humans** use Plane CE web UI (boards, Gantt, dashboards)
- **Fallback**: if API credentials aren't configured, mutations fall back to direct SQL (no notifications)

When `PLANE_*_API_URL` and `PLANE_*_API_KEY` are set, `create_issue`, `update_issue`, and `complete_issue` use the REST API at `/api/v1/workspaces/{slug}/projects/{id}/work-items/`. All read operations (`list_issues`, `get_issue`, `search_issues`, `query`) always use direct SQL.

## Tools

| Tool | Type | Description |
|------|------|-------------|
| `query` | Read | Run one SELECT/WITH/EXPLAIN statement in a PostgreSQL read-only transaction |
| `list_projects` | Read | List projects with open/total issue counts |
| `list_issues` | Read | List issues with filters (project, state, assignee, priority, label) |
| `get_issue` | Read | Full issue details with assignees, labels, description |
| `create_issue` | Write | Create issue with state resolution, sequence tracking, optional assignee |
| `update_issue` | Write | Partial update of fields including state transitions |
| `complete_issue` | Write | Batch mark issues as complete |
| `search_issues` | Read | Case-insensitive search across issue names and descriptions |

## Setup

### 1. Expose PostgreSQL

Add a `docker-compose.override.yml` alongside Plane's docker-compose:

```yaml
services:
  plane-db:
    ports:
      - "0.0.0.0:5432:5432"
```

Then recreate the DB container:

```bash
cd /opt/plane && docker compose up -d plane-db
```

### 2. Create database role

```sql
CREATE ROLE plane_mcp WITH LOGIN PASSWORD '<password>';
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO plane_mcp;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO plane_mcp;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO plane_mcp;
```

Add to `pg_hba.conf` inside the data directory:

```
host plane plane_mcp 0.0.0.0/0 md5
```

Reload: `docker exec plane-plane-db-1 pg_ctl reload -D /var/lib/postgresql/data`

### 3. Create API token

In the Plane web UI, go to Profile Settings > Personal Access Tokens and create a token. Or create one in the database:

```sql
INSERT INTO api_tokens (id, token, label, user_type, user_id, workspace_id, description, is_active, is_service, created_at, updated_at, allowed_rate_limit)
VALUES (gen_random_uuid(), 'plane_api_<hex>', 'mcp-server', 0, '<user-uuid>', '<workspace-uuid>', 'MCP server', true, false, NOW(), NOW(), '60/minute');
```

### 4. Configure MCP

In `.mcp.json`:

```json
{
  "mcpServers": {
    "plane": {
      "command": "npx",
      "args": ["-y", "@versedhand/plane-mcp"],
      "env": {
        "PLANE_PERSONAL_DB_HOST": "127.0.0.1",
        "PLANE_PERSONAL_DB_PORT": "5432",
        "PLANE_PERSONAL_DB_USER": "plane_mcp",
        "PLANE_PERSONAL_DB_PASSWORD": "...",
        "PLANE_PERSONAL_DB_NAME": "plane",
        "PLANE_PERSONAL_WORKSPACE_SLUG": "personal",
        "PLANE_PERSONAL_API_URL": "https://plane.example.com",
        "PLANE_PERSONAL_API_KEY": "plane_api_..."
      }
    }
  }
}
```

The `API_URL` and `API_KEY` are optional. Without them, mutations fall back to direct SQL (no notifications).

### 5. Build

```bash
npm install
npm run build
```

## Issue writes

The SQL fallback for `create_issue` locks the project’s number allocation until the transaction ends. A failed insert rolls back the entire create, including links.

- States belong to the issue's project. Omit `state` on create to use the first unstarted state or the first project state if none are unstarted. A blank or unknown state fails the write.
- `complete_issue` leaves an issue unchanged and reports it if the project has no completed state.
- Assignees must have an active account and active membership in the target workspace. An exact email wins over a partial match. Ambiguous matches fail.
- With no matching member, `create_issue` warns that the assignee was not set. `update_issue` rejects the change.
- `update_issue` replaces the requested assignments or labels. Use `assignee: ""` to unassign and `labels: []` to clear labels. The SQL fallback applies the entire replacement and accompanying field edits in one transaction.
- After either a REST or SQL update, `(verified)` requires the stored active assignee and label IDs to match the requested sets. Order is irrelevant. A mismatch reports which field differs. An edit with no requested state change warns about completion only if the issue became completed.

## Dates

Monthly recurrence uses `recur_monthday` when configured. A rule for the 31st falls on the last day of February and returns to March 31. Without a configured day it uses the current due day, capped at the end of the next month.

Every "today" is the **America/Chicago** date, computed in code (`chicagoToday()`) and passed to SQL as a parameter. The Plane DB sessions run in UTC, so SQL `CURRENT_DATE` is the UTC date and rolls to tomorrow at 18:00 CST; a test fails if `CURRENT_DATE` reappears in `src/queries.ts`. `tasks_due` tags `OVERDUE` when `target_date` is before the Chicago date.

## Descriptions

`create_issue` / `update_issue` take `description` as plain text: blank-line-separated paragraphs become separate
`<p>`, single newlines become `<br>`, and the text is HTML-escaped (before 1.3.7 the whole text went into ONE `<p>`
unescaped, so paragraphs, lists and tables ran together). `update_issue` also takes:

- `description_html` — HTML passed through unchanged, for real lists/headings/tables. Replaces the whole description.
- `prepend_line` — one line inserted as its own `<p>` at the top; the stored description is read and left byte-for-byte
  as it was (the Plane sweep's `AGENT: <lane> <date>` / `NEEDS ISAAC: ...` marker). A re-run with the same first line
  writes nothing. Not combinable with `description` or `description_html`.

`description` and `description_html` are mutually exclusive. Every description write is read back and compared as text; a
mismatch is reported as drift instead of `(verified)`. The prepend is read-then-write (the REST API has no atomic
prepend), so two writers editing the same description in the same instant can lose one edit.

## Output format

Compact one-liner for list operations:

```
[URGENT] OPS-12: Fix login bug | isaac | Due: 2026-03-05 | In Progress
[HIGH] OPS-8: Update docs | unassigned | Todo
```

Full detail for get_issue:

```
# OPS-12: Fix login bug
Priority: urgent | State: In Progress (started)
Assignees: Isaac (isaac@rirobinson.com)
Project: Operations
Labels: bug, frontend
Due: 2026-03-05
```

Table format for raw queries (same as LifeDB).

## SSH tunnel

If Plane's PostgreSQL isn't directly reachable (e.g., running on a Proxmox container without Tailscale), use an SSH tunnel:

```bash
ssh -f -N -L 15432:<container-ip>:5432 root@<proxmox-host>
```

Then set `PLANE_DB_PORT=15432`.

## Testing

`npm test` runs the pure-logic tests and skips the live-DB ones unless Plane DB env is set. Do not point that
env at a real instance: the live tests create issues. Instead run

```bash
npm run test:live-local    # docker required
```

which starts a throwaway `postgres:15` on 127.0.0.1, loads the structure of the Plane tables this package
touches (`test/fixtures/plane-schema.sql`, no data), seeds synthetic fixtures, and runs every test including
the write-path regressions (label scoped to its project, emptied `target_date` not completing an issue,
state change stamping `completed_at`). It forces every DB host to 127.0.0.1 and unsets the API env.
`prepublishOnly` and the GitHub workflow run it. After a Plane upgrade, refresh the fixture with
`pg_dump --schema-only --no-owner --no-privileges -t <the 11 tables>` (structure only).

## Releasing

Publishing is npm **Trusted Publishing** (OIDC from GitHub Actions); there is no npm token in this repo or its
secrets. ⚠️ **Status 2026-11-25: the workflow is in place but the npmjs.com Trusted Publisher entry is not yet**
**created** (npm requires account 2FA on the publishing account first), so a tag push will fail at `npm publish`
until it is. Bump and tag, then push the tag:

```bash
npm version patch          # commits package.json + lockfile and tags vX.Y.Z
git push --follow-tags
```

The tag runs `.github/workflows/publish.yml`, which checks the tag equals `package.json`'s version and runs
`npm publish --provenance` (so `prepublishOnly`: build + the live-local suite). npm accepts it because the
package's Settings → Trusted Publisher names `versedhand/plane-mcp` and workflow `publish.yml`; renaming the
workflow file breaks publishing until that entry is recreated. Each published version carries a provenance
attestation (`npm view @versedhand/plane-mcp dist.attestations`).
