import { beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { TaskRecord } from "@todalo/server/task-dto";
import type { TaskDto } from "@todalo/server/task-dto";
import { createMcpRoutes } from "./mcp-routes";

let tasks: (TaskRecord & { userId: string })[];
let tokens: { id: string; userId: string; token: string; name: string }[];
let published: { userId: string; task: TaskDto }[];
const now = new Date("2026-12-01T10:00:00Z");
const record = (fields: Partial<TaskRecord> & { id: string; title: string; userId: string }) => ({
  description: null, status: "todo" as const, priority: 4, projectId: null, sectionId: null, parentId: null, dueDate: null, dueDateEnd: null,
  deadline: null, completedAt: null, labelIds: [], recurrence: null, updatedAt: now, ...fields,
});

beforeEach(() => {
  tokens = [{ id: "k1", userId: "alice", token: "tdl_alice", name: "Claude" }];
  published = [];
  tasks = [
    record({ id: "t1", title: "Pay rent", userId: "alice", projectId: "home", dueDate: new Date("2026-12-01T00:00:00Z") }),
    record({ id: "t2", title: "Inbox idea", userId: "alice" }),
    record({ id: "t3", title: "Bob's secret", userId: "bob" }),
  ];
});

const own = (userId: string) => tasks.filter(task => task.userId === userId);
const app = createMcpRoutes({
  verify: async (headers) => headers.get("authorization")?.replace("Bearer ", "") ?? null,
  allowedOrigins: new Set(["http://localhost:5173"]),
  resolveToken: async (token) => tokens.find(row => row.token === token)?.userId ?? null,
  listTokens: async (userId) => tokens.filter(row => row.userId === userId).map(({ id, name, token }) => ({ id, name, hint: token.slice(-4), createdAt: now.toISOString(), lastUsedAt: null })),
  createToken: async (userId, name) => {
    const row = { id: `k${tokens.length + 1}`, userId, name, token: `tdl_new${tokens.length}` };
    tokens.push(row);
    return { token: row.token, agentToken: { id: row.id, name, hint: row.token.slice(-4), createdAt: now.toISOString(), lastUsedAt: null } };
  },
  revokeToken: async (userId, id) => { const before = tokens.length; tokens = tokens.filter(row => !(row.userId === userId && row.id === id)); return tokens.length < before; },
  tasks: async (userId, projectId) => own(userId).filter(task => !projectId || task.projectId === projectId),
  task: async (userId, id) => own(userId).find(task => task.id === id) ?? null,
  destinations: async () => ({ projects: [{ id: "home", name: "Home" }], sections: [{ id: "s1", name: "Bills", projectId: "home" }] }),
  labels: async () => [{ id: "l1", name: "errand" }],
  written: (userId, task) => published.push({ userId, task }),
  create: async (userId, input) => {
    const task = record({ ...input, userId, dueDate: input.dueDate ? new Date(input.dueDate) : null, deadline: null, dueDateEnd: null, recurrence: null, labelIds: input.labelIds ?? [] });
    tasks.push(task);
    return { task, created: true };
  },
  update: async (userId, id, details) => {
    const task = own(userId).find(row => row.id === id);
    if (!task) return null;
    Object.assign(task, { ...details, dueDate: details.dueDate ? new Date(details.dueDate) : null, deadline: null, dueDateEnd: null, recurrence: null });
    return task;
  },
  complete: async (userId, id) => {
    const task = own(userId).find(row => row.id === id);
    if (!task) return null;
    Object.assign(task, { status: "done", completedAt: now });
    return task;
  },
});

const connect = async (token: string) => {
  const client = new Client({ name: "test-agent", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://localhost/api/mcp"), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
    fetch: (url, init) => app.handle(new Request(String(url), init)),
  }));
  return client;
};
const call = async (client: Client, name: string, args: Record<string, unknown> = {}) => {
  const result = await client.callTool({ name, arguments: args }) as { content: { text: string }[]; isError?: boolean };
  return { error: result.isError === true, body: result.isError ? result.content[0]!.text : JSON.parse(result.content[0]!.text) };
};

describe("MCP endpoint", () => {
  it("refuses requests without a valid agent token, even a signed-in session", async () => {
    const init = { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) };
    expect((await app.handle(new Request("http://localhost/api/mcp", init))).status).toBe(401);
    const session = await app.handle(new Request("http://localhost/api/mcp", { ...init, headers: { ...init.headers, authorization: "Bearer alice" } }));
    expect(session.status).toBe(401);
    expect(session.headers.get("www-authenticate")).toBe("Bearer");
  });

  it("lists the tools an agent needs", async () => {
    const client = await connect("tdl_alice");
    const { tools } = await client.listTools();
    expect(tools.map(tool => tool.name).sort()).toEqual(["complete_task", "create_task", "list_projects", "list_tasks", "update_task"]);
  });

  it("creates, lists, updates and completes the token owner's tasks only", async () => {
    const client = await connect("tdl_alice");
    expect((await call(client, "list_projects")).body).toEqual({ projects: [{ id: "home", name: "Home", sections: [{ id: "s1", name: "Bills" }] }], inboxSections: [], labels: [{ id: "l1", name: "errand" }] });

    const created = await call(client, "create_task", { title: "Call the bank", dueDate: "2026-12-04T09:00:00+01:00", priority: 1, projectId: "home" });
    expect(created.body.task).toMatchObject({ title: "Call the bank", priority: 1, projectId: "home", dueDate: "2026-12-04T08:00:00.000Z" });
    expect(published).toEqual([{ userId: "alice", task: expect.objectContaining({ title: "Call the bank" }) }]);
    expect(tasks.at(-1)!.userId).toBe("alice");

    const listed = await call(client, "list_tasks", {});
    expect(listed.body.tasks.map((task: { title: string }) => task.title)).toEqual(["Pay rent", "Inbox idea", "Call the bank"]);
    expect((await call(client, "list_tasks", { projectId: "inbox" })).body.tasks.map((task: { id: string }) => task.id)).toEqual(["t2"]);
    expect((await call(client, "list_tasks", { search: "RENT" })).body.tasks.map((task: { id: string }) => task.id)).toEqual(["t1"]);
    expect((await call(client, "list_tasks", { dueBefore: "2026-12-01T23:59:59Z" })).body.tasks.map((task: { id: string }) => task.id)).toEqual(["t1"]);

    expect((await call(client, "update_task", { id: "t2", title: "Better idea", dueDate: null })).body.task).toMatchObject({ id: "t2", title: "Better idea" });
    expect((await call(client, "complete_task", { id: "t1" })).body.task).toMatchObject({ id: "t1", status: "done" });
    expect((await call(client, "list_tasks", {})).body.tasks.map((task: { id: string }) => task.id)).not.toContain("t1");

    // Bob's task is invisible and untouchable.
    expect(await call(client, "complete_task", { id: "t3" })).toEqual({ error: true, body: "No task with that ID." });
    expect(tasks.find(task => task.id === "t3")!.status).toBe("todo");
  });

  it("explains invalid input to the agent instead of writing", async () => {
    const client = await connect("tdl_alice");
    const result = await client.callTool({ name: "create_task", arguments: { title: "x", dueDate: "tomorrow" } });
    expect(result.isError).toBe(true);
    expect((await call(client, "create_task", { title: "x", dueDateEnd: "2026-12-04T09:00:00Z" })).body).toBe("dueDateEnd needs a dueDate.");
    expect(tasks).toHaveLength(3);
  });
});

describe("agent token settings", () => {
  const send = (method: string, path: string, init: { auth?: string; origin?: string; body?: unknown } = {}) => app.handle(new Request(`http://localhost${path}`, {
    method,
    headers: { ...(init.auth && { authorization: `Bearer ${init.auth}` }), ...(init.origin && { origin: init.origin, cookie: "x" }), ...(init.body !== undefined && { "content-type": "application/json" }) },
    ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
  }));

  it("lists, creates and revokes the session user's tokens", async () => {
    const list = await (await send("GET", "/api/v1/agent-tokens", { auth: "alice" })).json();
    expect(list).toEqual({ endpoint: "http://localhost/api/mcp", tokens: [expect.objectContaining({ id: "k1", name: "Claude", hint: "lice" })] });
    expect(JSON.stringify(list)).not.toContain("tdl_alice");

    const created = await send("POST", "/api/v1/agent-tokens", { auth: "alice", body: { name: "Codex" } });
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ token: expect.stringMatching(/^tdl_/), agentToken: { name: "Codex" } });

    expect((await send("DELETE", "/api/v1/agent-tokens/k1", { auth: "bob" })).status).toBe(404);
    expect((await send("DELETE", "/api/v1/agent-tokens/k1", { auth: "alice" })).status).toBe(200);
    expect(tokens.map(row => row.id)).toEqual(["k2"]);
  });

  it("guards writes like every other route", async () => {
    expect((await send("GET", "/api/v1/agent-tokens")).status).toBe(401);
    expect((await send("POST", "/api/v1/agent-tokens", { auth: "alice", body: { name: "" } })).status).toBe(400);
    expect((await send("POST", "/api/v1/agent-tokens", { origin: "https://evil.example", body: { name: "x" } })).status).toBe(403);
  });
});
