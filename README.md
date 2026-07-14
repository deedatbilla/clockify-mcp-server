# Clockify MCP Server

A local [Model Context Protocol](https://modelcontextprotocol.io) server that wraps the
[Clockify REST API](https://docs.clockify.me/) so AI agents (e.g. Cursor) can track time
without third-party MCP hosting limits.

## Tools

| Tool | Clockify endpoint |
| --- | --- |
| `get_current_user` | `GET /user` |
| `list_users` | `GET /workspaces/{workspaceId}/users` |
| `list_user_groups` | `GET /workspaces/{workspaceId}/user-groups` |
| `list_clients` | `GET /workspaces/{workspaceId}/clients` |
| `upsert_client` | `POST` / `PUT /workspaces/{workspaceId}/clients[/{id}]` |
| `delete_client` | `DELETE /workspaces/{workspaceId}/clients/{id}` |
| `list_projects` | `GET /workspaces/{workspaceId}/projects` |
| `upsert_project` | `POST` / `PUT /workspaces/{workspaceId}/projects[/{id}]` |
| `delete_project` | `DELETE /workspaces/{workspaceId}/projects/{id}` (archive first) |
| `list_tags` | `GET /workspaces/{workspaceId}/tags` |
| `upsert_tag` | `POST` / `PUT /workspaces/{workspaceId}/tags[/{id}]` |
| `delete_tag` | `DELETE /workspaces/{workspaceId}/tags/{id}` |
| `list_tasks` | `GET /workspaces/{workspaceId}/projects/{projectId}/tasks` |
| `upsert_task` | `POST` / `PUT .../projects/{projectId}/tasks[/{id}]` |
| `delete_task` | `DELETE .../projects/{projectId}/tasks/{id}` |
| `log_time` | `POST /workspaces/{workspaceId}/time-entries` |
| `get_time_entry` | `GET /workspaces/{workspaceId}/time-entries/{id}` |
| `update_time_entry` | `PUT /workspaces/{workspaceId}/time-entries/{id}` |
| `list_time_entries` | `GET /workspaces/{workspaceId}/user/{userId}/time-entries` |
| `delete_time_entry` | `DELETE /workspaces/{workspaceId}/time-entries/{id}` |

Upsert tools create when `id` is omitted and update when `id` is supplied.
All timestamps are UTC ISO-8601 (e.g. `2026-07-14T09:00:00Z`); task estimates are
ISO-8601 durations (e.g. `PT1H30M`).

## Setup

1. Install and build:

   ```bash
   npm install
   npm run build
   ```

2. Generate an API key in Clockify: **Profile Settings → Advanced → API → Generate**.

3. Register the server in Cursor (`~/.cursor/mcp.json`):

   ```json
   {
     "mcpServers": {
       "clockify-local": {
         "command": "node",
         "args": ["C:/Users/username/Documents/clockify-mcp/dist/index.js"],
         "env": { "CLOCKIFY_API_KEY": "your-api-key" }
       }
     }
   }
   ```

4. Reload Cursor (or toggle the server in Settings → MCP) and the five tools appear.

## Development

- Source lives in `src/`; `npm run build` compiles to `dist/`.
- The server uses stdio transport — Cursor spawns it as a child process; nothing to host.
