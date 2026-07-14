import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

import { clockifyRequest } from './clockify.js';

const INSTRUCTIONS = `# Clockify

Clockify tracks billable and non-billable work by workspace. Most resources are workspace-scoped; tasks are nested under projects; time entries can be read by id or listed for one user.

## Working Order

- Start with the current user profile to discover \`defaultWorkspace\`, \`activeWorkspace\`, and the current \`id\`.
- Use the workspace id for clients, projects, tags, users, user groups, and time entries.
- Use the project id before reading or writing tasks because task endpoints are project-scoped.
- Use a time entry id for single-record time entry reads, updates, and deletes. Use \`user_id\` when listing a user's time entries.

## Time entry date ranges

When listing a user's time entries with optional \`start\` and \`end\`, pass the calendar days you mean (a date like \`2026-06-10\` or UTC-midnight ISO is fine). The list matches Clockify UI days in the authenticated user's profile timezone — hours logged late in the evening on the last day of a range stay included even when their UTC timestamp falls on the next calendar day. For creating or updating entries, pass exact \`start\` and \`end\` instants in ISO-8601 with a \`Z\` suffix.

## CRUD Rules

- Upsert tools create when \`id\` is omitted and update when \`id\` is supplied.
- Delete tools remove the upstream resource. For projects, tags, tasks, and time entries, prefer fetching the record first when the id came from user text.
- Clockify expects ISO-8601 timestamps for time entry \`start\` and \`end\`, and ISO-8601 durations such as \`PT1H30M\` for task estimates.`;

const server = new McpServer(
  { name: 'clockify', version: '1.0.0' },
  { instructions: INSTRUCTIONS },
);

function jsonResult(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
}

function errorResult(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return { content: [{ type: 'text' as const, text: message }], isError: true };
}

/** Drop undefined values so PUT bodies only carry supplied fields. */
function compact(body: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
}

// Args are validated at runtime by the zod shape; typed loosely here because the
// SDK's overloads don't resolve with a generic shape parameter.
function tool(
  name: string,
  description: string,
  shape: z.ZodRawShape,
  handler: (args: any) => Promise<unknown> | unknown,
) {
  server.tool(name, description, shape, async (args: any) => {
    try {
      return jsonResult(await handler(args));
    } catch (error) {
      return errorResult(error);
    }
  });
}

// --- User & workspace ---

tool(
  'get_current_user',
  'Get the authenticated Clockify user: id, name, email, activeWorkspace, defaultWorkspace, and profile settings (including timezone). Call this first to discover workspace and user ids.',
  {},
  () => clockifyRequest('/user'),
);

tool(
  'list_users',
  'List users in a workspace, optionally filtered by name or email.',
  {
    workspaceId: z.string().describe('Workspace id from get_current_user'),
    name: z.string().optional().describe('Optional name/email filter'),
  },
  ({ workspaceId, name }) =>
    clockifyRequest(`/workspaces/${workspaceId}/users`, {
      query: { name, 'page-size': '50' },
    }),
);

tool(
  'list_user_groups',
  'List user groups in a workspace, optionally filtered by name.',
  {
    workspaceId: z.string().describe('Workspace id'),
    name: z.string().optional().describe('Optional group name filter'),
  },
  ({ workspaceId, name }) =>
    clockifyRequest(`/workspaces/${workspaceId}/user-groups`, {
      query: { name, 'page-size': '50' },
    }),
);

// --- Clients ---

tool(
  'list_clients',
  'List clients in a workspace, optionally filtered by name.',
  {
    workspaceId: z.string().describe('Workspace id'),
    name: z.string().optional().describe('Optional client name filter'),
  },
  ({ workspaceId, name }) =>
    clockifyRequest(`/workspaces/${workspaceId}/clients`, {
      query: { name, 'page-size': '50' },
    }),
);

tool(
  'upsert_client',
  'Create a client (omit id) or update one (supply id).',
  {
    workspaceId: z.string().describe('Workspace id'),
    id: z.string().optional().describe('Client id — omit to create, supply to update'),
    name: z.string().describe('Client name'),
    note: z.string().optional().describe('Optional note'),
    archived: z.boolean().optional().describe('Archive/unarchive on update'),
  },
  ({ workspaceId, id, name, note, archived }) =>
    id
      ? clockifyRequest(`/workspaces/${workspaceId}/clients/${id}`, {
          method: 'PUT',
          body: compact({ name, note, archived }),
        })
      : clockifyRequest(`/workspaces/${workspaceId}/clients`, {
          method: 'POST',
          body: compact({ name, note }),
        }),
);

tool(
  'delete_client',
  'Permanently delete a client by id.',
  {
    workspaceId: z.string().describe('Workspace id'),
    clientId: z.string().describe('Client id from list_clients'),
  },
  ({ workspaceId, clientId }) =>
    clockifyRequest(`/workspaces/${workspaceId}/clients/${clientId}`, { method: 'DELETE' }),
);

// --- Projects ---

tool(
  'list_projects',
  'List projects in a workspace, optionally filtered by name (case-insensitive substring match).',
  {
    workspaceId: z.string().describe('Workspace id from get_current_user'),
    name: z.string().optional().describe('Optional project name filter'),
  },
  ({ workspaceId, name }) =>
    clockifyRequest(`/workspaces/${workspaceId}/projects`, {
      query: { name, 'page-size': '50' },
    }),
);

tool(
  'upsert_project',
  'Create a project (omit id) or update one (supply id). To delete a project it must be archived first (archived: true).',
  {
    workspaceId: z.string().describe('Workspace id'),
    id: z.string().optional().describe('Project id — omit to create, supply to update'),
    name: z.string().optional().describe('Project name (required when creating)'),
    clientId: z.string().optional().describe('Client id to associate'),
    color: z.string().optional().describe('Hex color, e.g. #E91E63'),
    note: z.string().optional().describe('Optional note'),
    billable: z.boolean().optional().describe('Whether entries default to billable'),
    isPublic: z.boolean().optional().describe('Visible to all workspace members'),
    archived: z.boolean().optional().describe('Archive/unarchive on update'),
  },
  ({ workspaceId, id, name, clientId, color, note, billable, isPublic, archived }) => {
    const body = compact({ name, clientId, color, note, billable, isPublic, archived });
    if (id) {
      return clockifyRequest(`/workspaces/${workspaceId}/projects/${id}`, {
        method: 'PUT',
        body,
      });
    }
    if (!name) {
      throw new Error('name is required when creating a project');
    }
    return clockifyRequest(`/workspaces/${workspaceId}/projects`, { method: 'POST', body });
  },
);

tool(
  'delete_project',
  'Permanently delete a project by id. Clockify requires the project to be archived first — use upsert_project with archived: true.',
  {
    workspaceId: z.string().describe('Workspace id'),
    projectId: z.string().describe('Project id from list_projects'),
  },
  ({ workspaceId, projectId }) =>
    clockifyRequest(`/workspaces/${workspaceId}/projects/${projectId}`, { method: 'DELETE' }),
);

// --- Tags ---

tool(
  'list_tags',
  'List tags in a workspace, optionally filtered by name.',
  {
    workspaceId: z.string().describe('Workspace id'),
    name: z.string().optional().describe('Optional tag name filter'),
  },
  ({ workspaceId, name }) =>
    clockifyRequest(`/workspaces/${workspaceId}/tags`, {
      query: { name, 'page-size': '50' },
    }),
);

tool(
  'upsert_tag',
  'Create a tag (omit id) or update one (supply id).',
  {
    workspaceId: z.string().describe('Workspace id'),
    id: z.string().optional().describe('Tag id — omit to create, supply to update'),
    name: z.string().describe('Tag name'),
    archived: z.boolean().optional().describe('Archive/unarchive on update'),
  },
  ({ workspaceId, id, name, archived }) =>
    id
      ? clockifyRequest(`/workspaces/${workspaceId}/tags/${id}`, {
          method: 'PUT',
          body: compact({ name, archived }),
        })
      : clockifyRequest(`/workspaces/${workspaceId}/tags`, {
          method: 'POST',
          body: { name },
        }),
);

tool(
  'delete_tag',
  'Permanently delete a tag by id.',
  {
    workspaceId: z.string().describe('Workspace id'),
    tagId: z.string().describe('Tag id from list_tags'),
  },
  ({ workspaceId, tagId }) =>
    clockifyRequest(`/workspaces/${workspaceId}/tags/${tagId}`, { method: 'DELETE' }),
);

// --- Tasks (project-scoped) ---

tool(
  'list_tasks',
  'List tasks for a project, optionally filtered by name. Task endpoints are project-scoped.',
  {
    workspaceId: z.string().describe('Workspace id'),
    projectId: z.string().describe('Project id from list_projects'),
    name: z.string().optional().describe('Optional task name filter'),
  },
  ({ workspaceId, projectId, name }) =>
    clockifyRequest(`/workspaces/${workspaceId}/projects/${projectId}/tasks`, {
      query: { name, 'page-size': '50' },
    }),
);

tool(
  'upsert_task',
  'Create a task in a project (omit id) or update one (supply id). Estimates are ISO-8601 durations such as PT1H30M.',
  {
    workspaceId: z.string().describe('Workspace id'),
    projectId: z.string().describe('Project id the task belongs to'),
    id: z.string().optional().describe('Task id — omit to create, supply to update'),
    name: z.string().describe('Task name'),
    estimate: z.string().optional().describe('ISO-8601 duration estimate, e.g. PT1H30M'),
    status: z.enum(['ACTIVE', 'DONE']).optional().describe('Task status'),
    assigneeIds: z.array(z.string()).optional().describe('User ids assigned to the task'),
  },
  ({ workspaceId, projectId, id, name, estimate, status, assigneeIds }) => {
    const body = compact({ name, estimate, status, assigneeIds });
    return id
      ? clockifyRequest(`/workspaces/${workspaceId}/projects/${projectId}/tasks/${id}`, {
          method: 'PUT',
          body,
        })
      : clockifyRequest(`/workspaces/${workspaceId}/projects/${projectId}/tasks`, {
          method: 'POST',
          body,
        });
  },
);

tool(
  'delete_task',
  'Permanently delete a task by id.',
  {
    workspaceId: z.string().describe('Workspace id'),
    projectId: z.string().describe('Project id the task belongs to'),
    taskId: z.string().describe('Task id from list_tasks'),
  },
  ({ workspaceId, projectId, taskId }) =>
    clockifyRequest(`/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}`, {
      method: 'DELETE',
    }),
);

// --- Time entries ---

tool(
  'log_time',
  'Create a time entry. Timestamps are UTC ISO-8601, e.g. 2026-07-14T09:00:00Z.',
  {
    workspaceId: z.string().describe('Workspace id'),
    projectId: z.string().describe('Project id from list_projects'),
    start: z.string().describe('Start instant, UTC ISO-8601 with Z suffix'),
    end: z.string().describe('End instant, UTC ISO-8601 with Z suffix'),
    description: z.string().describe('What was worked on'),
    billable: z.boolean().optional().describe('Defaults to true'),
    taskId: z.string().optional().describe('Optional task id'),
    tagIds: z.array(z.string()).optional().describe('Optional tag ids'),
  },
  ({ workspaceId, projectId, start, end, description, billable, taskId, tagIds }) =>
    clockifyRequest(`/workspaces/${workspaceId}/time-entries`, {
      method: 'POST',
      body: compact({
        projectId,
        start,
        end,
        description,
        billable: billable ?? true,
        taskId,
        tagIds,
      }),
    }),
);

tool(
  'get_time_entry',
  'Get a single time entry by id.',
  {
    workspaceId: z.string().describe('Workspace id'),
    timeEntryId: z.string().describe('Time entry id'),
  },
  ({ workspaceId, timeEntryId }) =>
    clockifyRequest(`/workspaces/${workspaceId}/time-entries/${timeEntryId}`),
);

tool(
  'update_time_entry',
  'Update an existing time entry by id. start is required by the Clockify API; other fields replace the current values when supplied.',
  {
    workspaceId: z.string().describe('Workspace id'),
    timeEntryId: z.string().describe('Time entry id to update'),
    start: z.string().describe('Start instant, UTC ISO-8601 with Z suffix (required by Clockify)'),
    end: z.string().optional().describe('End instant, UTC ISO-8601 with Z suffix'),
    description: z.string().optional().describe('New description'),
    projectId: z.string().optional().describe('New project id'),
    billable: z.boolean().optional().describe('New billable flag'),
    taskId: z.string().optional().describe('New task id'),
    tagIds: z.array(z.string()).optional().describe('New tag ids'),
  },
  ({ workspaceId, timeEntryId, start, end, description, projectId, billable, taskId, tagIds }) =>
    clockifyRequest(`/workspaces/${workspaceId}/time-entries/${timeEntryId}`, {
      method: 'PUT',
      body: compact({ start, end, description, projectId, billable, taskId, tagIds }),
    }),
);

tool(
  'list_time_entries',
  "List a user's time entries, newest first. Optional start/end bound the range (UTC ISO-8601; calendar days match the user's profile timezone).",
  {
    workspaceId: z.string().describe('Workspace id'),
    userId: z.string().describe('User id from get_current_user'),
    start: z.string().optional().describe('Range start, UTC ISO-8601'),
    end: z.string().optional().describe('Range end, UTC ISO-8601'),
  },
  ({ workspaceId, userId, start, end }) =>
    clockifyRequest(`/workspaces/${workspaceId}/user/${userId}/time-entries`, {
      query: { start, end, 'page-size': '50' },
    }),
);

tool(
  'delete_time_entry',
  'Permanently delete a time entry by id.',
  {
    workspaceId: z.string().describe('Workspace id'),
    timeEntryId: z.string().describe('Time entry id (e.g. from list_time_entries)'),
  },
  ({ workspaceId, timeEntryId }) =>
    clockifyRequest(`/workspaces/${workspaceId}/time-entries/${timeEntryId}`, {
      method: 'DELETE',
    }),
);

const transport = new StdioServerTransport();
await server.connect(transport);
