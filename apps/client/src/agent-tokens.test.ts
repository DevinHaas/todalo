import { describe, expect, it } from "vitest";
import { AGENTS, agentSetup, browserAgentTokenTransport, TOKEN_PLACEHOLDER } from "./agent-tokens";

const endpoint = "https://todalo-api.bleat.ch/api/mcp";

describe("agent setup", () => {
  it("gives every agent the endpoint and the bearer token", () => {
    for (const { id } of AGENTS) {
      const text = agentSetup(id, endpoint, "tdl_abc");
      expect(text, id).toContain(endpoint);
      expect(text, id).toContain("Bearer tdl_abc");
    }
    expect(agentSetup("claude-code", endpoint)).toBe(`claude mcp add --scope user --transport http todalo ${endpoint} --header "Authorization: Bearer ${TOKEN_PLACEHOLDER}"`);
    expect(agentSetup("codex", endpoint, "tdl_abc")).toBe(`[mcp_servers.todalo]\nurl = "${endpoint}"\nhttp_headers = { Authorization = "Bearer tdl_abc" }`);
  });

  it("writes JSON configs that parse", () => {
    expect(JSON.parse(agentSetup("cursor", endpoint, "t"))).toEqual({ mcpServers: { todalo: { url: endpoint, headers: { Authorization: "Bearer t" } } } });
    expect(JSON.parse(agentSetup("vscode", endpoint, "t")).servers.todalo.type).toBe("http");
    expect(JSON.parse(agentSetup("gemini", endpoint, "t")).mcpServers.todalo.httpUrl).toBe(endpoint);
    expect(JSON.parse(agentSetup("claude-desktop", endpoint, "t")).mcpServers.todalo).toEqual({ command: "npx", args: ["-y", "mcp-remote", endpoint, "--header", "Authorization:${TODALO_AUTH}"], env: { TODALO_AUTH: "Bearer t" } });
  });
});

describe("agent token transport", () => {
  const respond = (status: number, body?: unknown) => {
    const calls: [string, RequestInit][] = [];
    const fetcher = (async (path: string, init: RequestInit) => { calls.push([path, init]); return new Response(body === undefined ? null : JSON.stringify(body), { status }); }) as unknown as typeof fetch;
    return { calls, transport: browserAgentTokenTransport(fetcher) };
  };

  it("lists, creates and revokes with the shared errors", async () => {
    const list = respond(200, { endpoint, tokens: [] });
    expect(await list.transport.list()).toEqual({ endpoint, tokens: [] });
    const create = respond(201, { token: "tdl_x", agentToken: { id: "k" } });
    expect((await create.transport.create("Codex")).token).toBe("tdl_x");
    expect(create.calls[0]![1]).toMatchObject({ method: "POST", body: '{"name":"Codex"}' });
    const revoke = respond(200, { id: "a/b" });
    await revoke.transport.revoke("a/b");
    expect(revoke.calls[0]![0]).toBe("/api/v1/agent-tokens/a%2Fb");
    await expect(respond(401).transport.list()).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    await expect(respond(403).transport.create("x")).rejects.toMatchObject({ code: "SAVE_FAILED" });
  });
});
