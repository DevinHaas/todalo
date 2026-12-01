import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { AGENTS, agentSetup, agentTokenKeys, agentTokens, agentTokensQuery, type AgentId } from "./agent-tokens";
import { copyText } from "./links";
import { Input } from "./ui";

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return <button type="button" className="button outline agent-copy" aria-label={label}
    onClick={() => void copyText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>
    {copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy"}
  </button>;
}

const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

/** Settings → Integrations: connect Claude, Codex and other agents over MCP. */
export function AgentSettingsScreen({ userId }: { userId: string }) {
  const cache = useQueryClient();
  const query = useQuery(agentTokensQuery(userId));
  const refresh = () => void cache.invalidateQueries({ queryKey: agentTokenKeys.all(userId) });
  const [name, setName] = useState("");
  const [agent, setAgent] = useState<AgentId>("claude-code");
  // Shown once: it is never stored in the clear, so leaving Settings forgets it.
  const [fresh, setFresh] = useState<{ id: string; token: string } | null>(null);
  const create = useMutation({ mutationFn: agentTokens.create, onSuccess: ({ token, agentToken }) => { setFresh({ id: agentToken.id, token }); setName(""); }, onSettled: refresh });
  const revoke = useMutation({ mutationFn: agentTokens.revoke, onSuccess: (_, id) => { if (fresh?.id === id) setFresh(null); }, onSettled: refresh });
  const submit = (event: FormEvent) => { event.preventDefault(); if (name.trim()) create.mutate(name.trim()); };

  const endpoint = query.data?.endpoint ?? "";
  const setup = agentSetup(agent, endpoint, fresh?.token);
  const chosen = AGENTS.find(item => item.id === agent)!;
  const error = create.error ?? revoke.error;

  return <section id="agents" className="agent-settings" aria-labelledby="agents-title">
    <h2 id="agents-title" className="settings-heading">AI agents (MCP)</h2>
    <p className="setting-hint">Let Claude, Codex, Cursor and other AI agents create and update your tasks. They use their own AI, so this costs nothing extra. Each agent gets its own token, which you can revoke at any time.</p>
    {error && <p className="error" role="alert">{error.message}</p>}

    <form className="import-card agent-create" onSubmit={submit}>
      <label className="setting-title" htmlFor="agent-token-name">1. Create a token</label>
      <div className="agent-create-row">
        <Input id="agent-token-name" value={name} maxLength={60} placeholder="e.g. Claude Code on my Mac" onChange={(event) => setName(event.target.value)} />
        <button type="submit" className="button" disabled={!name.trim() || create.isPending}>{create.isPending ? "Creating…" : "Create token"}</button>
      </div>
      {fresh && <div className="agent-fresh" role="status">
        <p><strong>Copy this token now.</strong> You won't see it again. It's already filled into the setup below.</p>
        <div className="agent-code-row"><code className="agent-token">{fresh.token}</code><CopyButton text={fresh.token} label="Copy token" /></div>
      </div>}
    </form>

    <div className="import-card agent-setup">
      <span className="setting-title">2. Connect your agent</span>
      <div className="agent-tabs" role="radiogroup" aria-label="Agent">
        {AGENTS.map(item => <button key={item.id} type="button" role="radio" aria-checked={agent === item.id} className="chip" onClick={() => setAgent(item.id)}>{item.name}</button>)}
      </div>
      <p className="setting-hint">{chosen.where}</p>
      {query.isPending ? <p className="state" role="status">Loading…</p> : <div className="agent-code-row">
        <pre className="agent-snippet"><code>{setup}</code></pre>
        <CopyButton text={setup} label={`Copy ${chosen.name} setup`} />
      </div>}
      {!fresh && <p className="setting-hint">Replace YOUR_TODALO_TOKEN with a token from step 1.</p>}
      <p className="setting-hint">Then ask your agent something like "Add a task to call the bank on Friday at 9" or "What's due today in todalo?"</p>
    </div>

    {query.isError && <p className="error" role="alert">{query.error.message} <button type="button" className="text-action" onClick={() => void query.refetch()}>Try again</button></p>}
    {!!query.data?.tokens.length && <ul className="agent-tokens" aria-label="Agent tokens">
      {query.data.tokens.map(token => <li key={token.id} className="agent-token-row">
        <div>
          <span className="setting-title">{token.name}</span>
          <span className="setting-hint"> ••••{token.hint} · Created {when(token.createdAt)} · {token.lastUsedAt ? `Last used ${when(token.lastUsedAt)}` : "Never used"}</span>
        </div>
        <button type="button" className="button outline" disabled={revoke.isPending && revoke.variables === token.id} onClick={() => revoke.mutate(token.id)}>Revoke</button>
      </li>)}
    </ul>}
  </section>;
}
