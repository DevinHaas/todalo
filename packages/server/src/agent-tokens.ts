// Personal access tokens for AI agents: the /mcp endpoint's only credential.
// The plain token is shown once at creation; only its SHA-256 is stored.
import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@todalo/db";
import { agentTokens } from "@todalo/db/schema";

export const TOKEN_PREFIX = "tdl_";
/** Bounds what one account can mint; revoke one to make another. */
export const MAX_AGENT_TOKENS = 20;

export interface AgentTokenDto { id: string; name: string; hint: string; createdAt: string; lastUsedAt: string | null }

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

const columns = { id: agentTokens.id, name: agentTokens.name, hint: agentTokens.hint, createdAt: agentTokens.createdAt, lastUsedAt: agentTokens.lastUsedAt };
const toDto = (row: { id: string; name: string; hint: string; createdAt: Date; lastUsedAt: Date | null }): AgentTokenDto =>
  ({ ...row, createdAt: row.createdAt.toISOString(), lastUsedAt: row.lastUsedAt?.toISOString() ?? null });

export async function listAgentTokens(userId: string) {
  return (await db.select(columns).from(agentTokens).where(eq(agentTokens.userId, userId)).orderBy(desc(agentTokens.createdAt))).map(toDto);
}

/** null: the account already holds MAX_AGENT_TOKENS. */
export async function createAgentToken(userId: string, name: string): Promise<{ token: string; agentToken: AgentTokenDto } | null> {
  const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(agentTokens).where(eq(agentTokens.userId, userId));
  if (count >= MAX_AGENT_TOKENS) return null;
  const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
  const [row] = await db.insert(agentTokens).values({ userId, name, tokenHash: hashToken(token), hint: token.slice(-4) }).returning(columns);
  return { token, agentToken: toDto(row!) };
}

export async function revokeAgentToken(userId: string, id: string) {
  return (await db.delete(agentTokens).where(and(eq(agentTokens.userId, userId), eq(agentTokens.id, id))).returning({ id: agentTokens.id })).length > 0;
}

/** The token's user, or null. Marks it used (at most once a minute per token). */
export async function resolveAgentToken(token: string): Promise<string | null> {
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const hash = hashToken(token);
  const [row] = await db.select({ userId: agentTokens.userId, lastUsedAt: agentTokens.lastUsedAt }).from(agentTokens).where(eq(agentTokens.tokenHash, hash));
  if (!row) return null;
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
    void db.update(agentTokens).set({ lastUsedAt: new Date() }).where(eq(agentTokens.tokenHash, hash)).catch(() => {});
  }
  return row.userId;
}
