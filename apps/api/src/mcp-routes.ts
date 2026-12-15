// AI agents (Claude, Codex, Cursor, …) reach todalo through MCP at /api/mcp with
// a personal access token (Settings → Integrations). The agent's own model reads
// the user's words; this server only reads and writes tasks, so no LLM cost here.
import { Elysia } from "elysia";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { toTaskDto, type TaskDto, type TaskRecord } from "@todalo/server/task-dto";
import type { AgentTokenDto } from "@todalo/server/agent-tokens";
import type { TaskWrites } from "./task-routes";
import { writeUser } from "./project-routes";

export interface McpStore extends Pick<TaskWrites, "create" | "complete" | "update"> {
  verify(headers: Headers): Promise<string | null>;
  allowedOrigins: ReadonlySet<string>;
  resolveToken(token: string): Promise<string | null>;
  listTokens(userId: string): Promise<AgentTokenDto[]>;
  /** null: the account holds the most tokens it may. */
  createToken(userId: string, name: string): Promise<{ token: string; agentToken: AgentTokenDto } | null>;
  revokeToken(userId: string, id: string): Promise<boolean>;
  tasks(userId: string, projectId?: string): Promise<TaskRecord[]>;
  task(userId: string, id: string): Promise<TaskRecord | null>;
  destinations(userId: string): Promise<{ projects: { id: string; name: string }[]; sections: { id: string; name: string; projectId: string | null }[] }>;
  labels(userId: string): Promise<{ id: string; name: string }[]>;
  /** Live sync: the user's open apps show the agent's change at once. */
  written(userId: string, task: TaskDto): void;
  /** Public URL of the endpoint; defaults to this request's origin + /api/mcp. */
  endpoint?: string;
}

const UNAUTHENTICATED = { code: "UNAUTHENTICATED", message: "Please sign in again." } as const;
const FORBIDDEN = { code: "FORBIDDEN_ORIGIN", message: "This request was not sent by todalo." } as const;
const INVALID = { code: "INVALID_INPUT", message: "Check your entry and try again." } as const;
const NOT_FOUND = { code: "NOT_FOUND", message: "This token does not exist." } as const;
const TOO_MANY = { code: "PLAN_LIMIT", message: "You have the most agent tokens an account can hold. Revoke one first." } as const;
const tokenName = z.object({ name: z.string().trim().min(1).max(60) }).strict();

// Due dates as the app stores them: an instant. A day without a time is local midnight.
const instant = z.iso.datetime({ offset: true }).describe("ISO 8601 with offset, e.g. 2026-12-01T09:00:00+01:00. A day without a time: local midnight, e.g. 2026-12-01T00:00:00+01:00.");
const priority = z.number().int().min(1).max(4).describe("1 = highest (red flag) … 4 = normal (default).");

/** What an agent sees of a task: no sort internals, no empty fields. */
const brief = (task: TaskRecord) => {
  const dto = toTaskDto(task);
  return Object.fromEntries(Object.entries({
    id: dto.id, title: dto.title, description: dto.description || null, status: dto.status, priority: dto.priority,
    projectId: dto.projectId, sectionId: dto.sectionId, parentId: dto.parentId, dueDate: dto.dueDate, dueDateEnd: dto.dueDateEnd,
    deadline: dto.deadline, completedAt: dto.completedAt, labelIds: dto.labelIds.length ? dto.labelIds : null,
    recurrence: dto.recurrence,
  }).filter(([, value]) => value !== null));
};

const ok = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] });
const fail = (text: string) => ({ content: [{ type: "text" as const, text }], isError: true });

/** One server per request (stateless): every call carries its own token. */
export function todaloMcpServer(store: McpStore, userId: string) {
  const server = new McpServer({ name: "todalo", version: "1.0.0" }, {
    instructions: "todalo is the user's task manager. Call list_projects first to learn project, section and label IDs, then create or update tasks. Ask before completing tasks the user did not name.",
  });

  server.registerTool("list_projects", {
    title: "List projects, sections and labels",
    description: "The user's active projects (with their sections), the Inbox's sections, and labels, with the IDs other tools take. Tasks without a project live in the Inbox; an Inbox section takes no projectId.",
    annotations: { readOnlyHint: true },
  }, async () => {
    const [{ projects, sections }, labels] = await Promise.all([store.destinations(userId), store.labels(userId)]);
    return ok({
      projects: projects.map(project => ({ id: project.id, name: project.name, sections: sections.filter(section => section.projectId === project.id).map(({ id, name }) => ({ id, name })) })),
      inboxSections: sections.filter(section => section.projectId === null).map(({ id, name }) => ({ id, name })),
      labels: labels.map(({ id, name }) => ({ id, name })),
    });
  });

  server.registerTool("list_tasks", {
    title: "List tasks",
    description: "Open tasks, optionally in one project (\"inbox\" for the Inbox), matching a search, or due by a date. Newest-first is not guaranteed; the app's manual order is kept.",
    inputSchema: {
      projectId: z.string().max(200).optional().describe("A project ID from list_projects, or \"inbox\"."),
      search: z.string().max(200).optional().describe("Case-insensitive text in the title or description."),
      dueBefore: instant.optional().describe("Only tasks due at or before this instant (e.g. the end of today for a Today list)."),
      includeCompleted: z.boolean().optional().describe("Include completed tasks (default false)."),
      limit: z.number().int().min(1).max(200).optional().describe("Default 50."),
    },
    annotations: { readOnlyHint: true },
  }, async ({ projectId, search, dueBefore, includeCompleted, limit }) => {
    const inbox = projectId === "inbox";
    const needle = search?.toLowerCase();
    const by = dueBefore ? new Date(dueBefore).getTime() : null;
    const rows = (await store.tasks(userId, inbox ? undefined : projectId)).filter(task =>
      (includeCompleted || task.status !== "done")
      && (!inbox || task.projectId === null)
      && (!needle || task.title.toLowerCase().includes(needle) || task.description?.toLowerCase().includes(needle))
      && (by === null || (task.dueDate != null && new Date(task.dueDate).getTime() <= by)));
    const max = limit ?? 50;
    return ok({ tasks: rows.slice(0, max).map(brief), ...(rows.length > max && { more: rows.length - max }) });
  });

  server.registerTool("create_task", {
    title: "Create a task",
    description: "Adds a task. Without projectId it goes to the Inbox. Returns the created task.",
    inputSchema: {
      title: z.string().trim().min(1).max(500),
      description: z.string().max(10_000).optional(),
      dueDate: instant.optional(),
      dueDateEnd: instant.optional().describe("End of a time block; needs dueDate."),
      deadline: instant.optional().describe("A hard deadline, separate from when the task is planned."),
      priority: priority.optional(),
      projectId: z.string().min(1).max(200).optional(),
      sectionId: z.string().min(1).max(200).optional(),
      parentId: z.string().min(1).max(200).optional().describe("Makes this a sub-task of that task."),
      labelIds: z.array(z.string().min(1).max(200)).max(50).optional(),
    },
  }, async (input) => {
    if (input.dueDateEnd && !input.dueDate) return fail("dueDateEnd needs a dueDate.");
    try {
      const result = await store.create(userId, { id: crypto.randomUUID(), ...input });
      if (!result) return fail("The task could not be created. Try again.");
      store.written(userId, toTaskDto(result.task));
      return ok({ task: brief(result.task) });
    } catch {
      return fail("The task could not be created. Check that the project, section, parent and label IDs come from list_projects or list_tasks.");
    }
  });

  server.registerTool("update_task", {
    title: "Update a task",
    description: "Changes only the fields given. Pass null to clear a date.",
    inputSchema: {
      id: z.string().min(1).max(200),
      title: z.string().trim().min(1).max(500).optional(),
      description: z.string().max(10_000).optional(),
      dueDate: instant.nullable().optional(),
      dueDateEnd: instant.nullable().optional(),
      deadline: instant.nullable().optional(),
      priority: priority.optional(),
      labelIds: z.array(z.string().min(1).max(200)).max(50).optional().describe("The full set; [] clears."),
    },
  }, async ({ id, ...change }) => {
    const task = await store.task(userId, id);
    if (!task) return fail("No task with that ID.");
    const dto = toTaskDto(task);
    const dueDate = change.dueDate !== undefined ? change.dueDate : dto.dueDate;
    const dueDateEnd = change.dueDateEnd !== undefined ? change.dueDateEnd : dueDate === null ? null : dto.dueDateEnd;
    if (dueDateEnd && !dueDate) return fail("dueDateEnd needs a dueDate.");
    try {
      const result = await store.update(userId, id, {
        updatedAt: dto.updatedAt!, title: change.title ?? dto.title, description: change.description ?? dto.description ?? "",
        priority: change.priority ?? dto.priority, deadline: change.deadline !== undefined ? change.deadline : dto.deadline,
        dueDate, dueDateEnd, recurrence: dto.recurrence, ...(change.labelIds && { labelIds: change.labelIds }),
      });
      if (result === "changed") return fail("The task changed while updating. Read it again and retry.");
      if (!result) return fail("No task with that ID.");
      store.written(userId, toTaskDto(result));
      return ok({ task: brief(result) });
    } catch {
      return fail("The task could not be updated. Check the label IDs.");
    }
  });

  server.registerTool("complete_task", {
    title: "Complete a task",
    description: "Marks a task done. A repeating task moves to its next date instead.",
    inputSchema: { id: z.string().min(1).max(200) },
  }, async ({ id }) => {
    const result = await store.complete(userId, id, {});
    if (result === "criteria") return fail("This milestone still has open done criteria; complete it in the app.");
    if (result === "changed") return fail("The task changed meanwhile. Read it again and retry.");
    if (!result) return fail("No task with that ID.");
    store.written(userId, toTaskDto(result));
    return ok({ task: brief(result) });
  });

  return server;
}

export function createMcpRoutes(store: McpStore) {
  const writer = (request: Request) => writeUser(store, request);
  // ponytail: per-process fixed window; move to a shared store if the API runs on several machines.
  const window = new Map<string, { start: number; count: number }>();
  const limited = (userId: string, now = Date.now()) => {
    const slot = window.get(userId);
    if (!slot || now - slot.start > 60_000) { if (window.size > 10_000) window.clear(); window.set(userId, { start: now, count: 1 }); return false; }
    return ++slot.count > 120;
  };
  const endpoint = (request: Request) => {
    if (store.endpoint) return store.endpoint;
    const url = new URL(request.url);
    const proto = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
    return `${proto}://${request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host}/api/mcp`;
  };

  return new Elysia()
    // Settings → Integrations: the user's tokens (the app's own session, never an agent token).
    .group("/api/v1/agent-tokens", app => app
      .onAfterHandle(({ set }) => { set.headers["cache-control"] = "no-store"; })
      .get("", async ({ request, status }) => {
        const userId = await store.verify(request.headers);
        if (!userId) return status(401, UNAUTHENTICATED);
        return { endpoint: endpoint(request), tokens: await store.listTokens(userId) };
      })
      .post("", async ({ request, body, status }) => {
        const userId = await writer(request);
        if (userId === "forbidden") return status(403, FORBIDDEN);
        if (!userId) return status(401, UNAUTHENTICATED);
        const input = tokenName.safeParse(body);
        if (!input.success) return status(400, INVALID);
        const created = await store.createToken(userId, input.data.name);
        return created ? status(201, created) : status(403, TOO_MANY);
      })
      .delete("/:id", async ({ request, params, status }) => {
        const userId = await writer(request);
        if (userId === "forbidden") return status(403, FORBIDDEN);
        if (!userId) return status(401, UNAUTHENTICATED);
        return await store.revokeToken(userId, params.id) ? { id: params.id } : status(404, NOT_FOUND);
      }))
    // Streamable HTTP, stateless, JSON answers. Only an agent token opens it.
    .all("/api/mcp", async ({ request }) => {
      const token = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
      const userId = token ? await store.resolveToken(token) : null;
      if (!userId) return Response.json({ jsonrpc: "2.0", error: { code: -32001, message: "Missing or revoked todalo agent token. Create one in todalo: Settings → Integrations → AI agents." }, id: null }, { status: 401, headers: { "www-authenticate": "Bearer" } });
      if (limited(userId)) return Response.json({ jsonrpc: "2.0", error: { code: -32002, message: "Too many requests. Wait a minute and try again." }, id: null }, { status: 429, headers: { "retry-after": "60" } });
      const server = todaloMcpServer(store, userId);
      const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      await server.connect(transport);
      try { return await transport.handleRequest(request); }
      finally { void server.close(); }
    }, { parse: "none" });
}
