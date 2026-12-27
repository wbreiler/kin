# Kin

Local family tree app with an owner workspace and a separate family directory.

## Family review fork

- Sign in as `owner` to use the tree, notes, atlas, timeline and Hints. Set a strong `KIN_OWNER_PASSWORD` before startup. Kin listens on loopback by default. Use HTTPS through a trusted proxy before sharing. Preserve the Host header.
- Set a distinct `KIN_FAMILY_PASSWORD` to enable `/family`. The username is `family`. Relatives see names only unless a Verified Primary death matches the profile. Birth dates also require a matching Verified Primary birth. Family credentials cannot open owner APIs, media, exports or backups.
- Select **Hints** to approve or reject agent changes. People, relationships, removals and bulk edits wait for approval. Include `review_reason` with source references. New people get IDs after approval. Notes and evidence links are immediate. MCP has private research access regardless of browser credentials.
- Grade facts as Candidate, Likely, Documented, Strongly Supported, Verified Primary or Disputed. Existing Kin verification remains a legacy label. Only Likely replaces an existing profile date during hint approval. Disputed facts never set profile dates. GEDCOM omits disputed and proposed facts. Use full backups to preserve evidence grades.
- Filter **Atlas** by decade, place or search term. Select an unmapped place to enter coordinates. The offline world outline uses public-domain Natural Earth 1:110m data. Each participant has a separate timeline entry.

### Import a Found family bundle

Back up your original archive. Choose a new directory outside the source tree. Use the same absolute directory for the web process and MCP.

```sh
export KIN_DATA_DIR="$HOME/kin-preview"
bun run import:found /absolute/path/to/published-bundle.json
```

The importer refuses existing directories. It copies the projected names, relationships, event participation, source groups and available coordinates. It excludes protected dates and private files. It records parentage as unspecified and partnerships without assuming marriage. Relationship grades appear as profile facts. Found source groups may cover multiple records. Preserve the original library for exact citations, unprojected disputes and scans. Do not treat a projected bundle as a full backup.

Data is stored locally in a SQLite database and an uploads folder (`data/`).

Connect an AI agent via MCP to research for you and review changes in the browser.

<img src="docs/screenshots/tree.png" alt="Kin family tree view" width="100%">

## Features

- Tree viewer: pan and zoom, inspect, and track relationships
- Research inbox: Markdown notes with full-text search and statuses
- MCP server: let agents manage everything for you over MCP
- Review queue: see proposed facts with their evidence
- GEDCOM & backups: import and export GEDCOM files (`.ged`), download backups of your data

## Quick start

Requires [Bun](https://bun.sh).

```bash
git clone https://github.com/wbreiler/kin.git
cd kin
bun install
bun run build
# Set KIN_OWNER_PASSWORD in the environment or an untracked .env.local file.
bun run start
```

Open `http://localhost:3000`. To try it with sample data first:

```bash
bun run kin seed
```

For development with hot reload, run `bun run dev` and open `http://localhost:5173`.

## MCP setup

Add Kin as a stdio MCP server in your client config (ChatGPT or Claude Desktop, Codex, Claude Code, Pi, Grok, etc.):

```json
{
  "mcpServers": {
    "kin": {
      "command": "bun",
      "args": ["/absolute/path/to/kin/src/cli.ts", "mcp"],
      "env": { "KIN_DATA_DIR": "/absolute/path/to/kin-preview" }
    }
  }
}
```

## Screenshots

<img src="docs/screenshots/person.png" alt="Person profile view" width="100%">

<img src="docs/screenshots/people.png" alt="People directory view" width="100%">

<img src="docs/screenshots/inbox.png" alt="Research inbox and notes view" width="100%">

<img src="docs/screenshots/hints.png" alt="Hints review queue view" width="100%">

## Private reverse proxy

Build the client with `bun run build --base=/kin/` for a deployment at `/kin/`. Strip that prefix in the reverse proxy and preserve the incoming Host header. Disable buffering for the events stream. Serve only over private HTTPS. Bind the upstream to loopback. Standalone builds accept absolute paths in `KIN_CLIENT_DIR` and `KIN_SCHEMA_PATH`.

Set a separate random `KIN_MCP_TOKEN` of at least 32 characters to enable stateless Streamable HTTP at `/mcp` behind the same proxy. Use bearer authentication. Leave it unset to disable remote MCP. The token allows private research access and proposal submission. Browser credentials do not grant MCP access.
