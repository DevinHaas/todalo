import { invoke, isTauri } from "@tauri-apps/api/core";
import { queryOptions } from "@tanstack/react-query";
import type { AgentTokenDto } from "../../../packages/server/src/agent-tokens";
import { AccountTransportError, nativeAccountError } from "./errors";

export type { AgentTokenDto };
export interface AgentTokensDto { endpoint: string; tokens: AgentTokenDto[] }

/** Settings → Integrations → AI agents: the MCP endpoint's personal access tokens. */
export interface AgentTokenTransport {
  list(): Promise<AgentTokensDto>;
  /** The plain token comes back once, here. */
  create(name: string): Promise<{ token: string; agentToken: AgentTokenDto }>;
  revoke(id: string): Promise<void>;
}

export function browserAgentTokenTransport(fetcher: typeof fetch = fetch): AgentTokenTransport {
  async function request<T>(method: string, path = "", body?: unknown): Promise<T | null> {
    let response: Response;
    try {
      response = await fetcher(`/api/v1/agent-tokens${path}`, {
        method, credentials: "same-origin", cache: "no-store",
        ...(body !== undefined && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      });
    } catch { throw new AccountTransportError("CONNECTION_FAILED"); }
    if (response.status === 401) throw new AccountTransportError("UNAUTHENTICATED");
    if (response.status === 400) throw new AccountTransportError("INVALID_INPUT");
    if (response.status === 404) return null;
    if (!response.ok) throw new AccountTransportError(method === "GET" ? "SETTINGS_UNAVAILABLE" : "SAVE_FAILED");
    try { return await response.json() as T; }
    catch { throw new AccountTransportError("INVALID_RESPONSE"); }
  }
  return {
    list: async () => (await request<AgentTokensDto>("GET")) ?? { endpoint: "", tokens: [] },
    create: async (name) => { const created = await request<{ token: string; agentToken: AgentTokenDto }>("POST", "", { name }); if (!created) throw new AccountTransportError("INVALID_RESPONSE"); return created; },
    revoke: async (id) => { await request("DELETE", `/${encodeURIComponent(id)}`); },
  };
}

export function agentTokenTransport(): AgentTokenTransport {
  if (!isTauri()) return browserAgentTokenTransport();
  const command = async <T,>(name: string, args?: Record<string, unknown>): Promise<T> => {
    try { return await invoke<T>(name, args); }
    catch (error) { throw nativeAccountError(error); }
  };
  // Fixed native commands; Rust attaches the Keychain bearer.
  return {
    list: () => command("agent_tokens"),
    create: (name) => command("create_agent_token", { name }),
    revoke: async (id) => { await command("revoke_agent_token", { id }); },
  };
}

export const agentTokens = agentTokenTransport();
export const agentTokenKeys = { all: (userId: string) => ["user", userId, "agent-tokens"] as const };
export const agentTokensQuery = (userId: string) => queryOptions({ queryKey: agentTokenKeys.all(userId), queryFn: () => agentTokens.list() });

export const AGENTS = [
  { id: "claude-code", name: "Claude Code", where: "Run in a terminal:" },
  { id: "codex", name: "Codex", where: "Add to ~/.codex/config.toml:" },
  { id: "claude-desktop", name: "Claude Desktop", where: "Add to claude_desktop_config.json (Settings → Developer → Edit Config), then restart Claude:" },
  { id: "cursor", name: "Cursor", where: "Add to ~/.cursor/mcp.json:" },
  { id: "vscode", name: "VS Code", where: "Add to .vscode/mcp.json, or run MCP: Add Server:" },
  { id: "gemini", name: "Gemini CLI", where: "Add to ~/.gemini/settings.json:" },
  { id: "prompt", name: "Any agent", where: "Paste this into your agent and it sets itself up:" },
] as const;
export type AgentId = typeof AGENTS[number]["id"];
export const TOKEN_PLACEHOLDER = "YOUR_TODALO_TOKEN";

const json = (value: unknown) => JSON.stringify(value, null, 2);

/** The setup text for one agent; `token` is the fresh one, or the placeholder once it's gone. */
export function agentSetup(agent: AgentId, endpoint: string, token = TOKEN_PLACEHOLDER): string {
  const bearer = `Bearer ${token}`;
  switch (agent) {
    case "claude-code": return `claude mcp add --scope user --transport http todalo ${endpoint} --header "Authorization: ${bearer}"`;
    case "codex": return `[mcp_servers.todalo]\nurl = "${endpoint}"\nhttp_headers = { Authorization = "${bearer}" }`;
    case "claude-desktop": return json({ mcpServers: { todalo: { command: "npx", args: ["-y", "mcp-remote", endpoint, "--header", "Authorization:${TODALO_AUTH}"], env: { TODALO_AUTH: bearer } } } });
    case "cursor": return json({ mcpServers: { todalo: { url: endpoint, headers: { Authorization: bearer } } } });
    case "vscode": return json({ servers: { todalo: { type: "http", url: endpoint, headers: { Authorization: bearer } } } });
    case "gemini": return json({ mcpServers: { todalo: { httpUrl: endpoint, headers: { Authorization: bearer } } } });
    case "prompt": return [
      "Connect yourself to my todalo task manager as an MCP server, so you can create and manage my tasks.",
      "",
      `- Name: todalo`,
      `- Transport: Streamable HTTP`,
      `- URL: ${endpoint}`,
      `- Header: Authorization: ${bearer}`,
      "",
      "Add it to your own MCP configuration the way your client supports remote HTTP servers with a custom header. Then call the todalo list_projects tool to confirm it works, and tell me which projects you see.",
    ].join("\n");
  }
}
