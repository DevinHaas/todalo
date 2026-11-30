// Settings → Integrations → AI agents: the account's MCP tokens. Fixed paths;
// a revoke carries one checked ID and a create one trimmed name.
use crate::auth::NativeAuth;
use crate::reads::valid_id;
use reqwest::Method;
use serde_json::Value;

const INVALID: &str = "Check your entry and try again.";
const INVALID_RESPONSE: &str = "The server returned an invalid response.";

/// `{ endpoint, tokens }`.
#[tauri::command]
pub async fn agent_tokens(state: tauri::State<'_, NativeAuth>) -> Result<Value, String> {
    state
        .read("/api/v1/agent-tokens")
        .await?
        .ok_or_else(|| INVALID_RESPONSE.to_owned())
}

/// `{ token, agentToken }`: the plain token, shown once.
#[tauri::command]
pub async fn create_agent_token(
    state: tauri::State<'_, NativeAuth>,
    name: String,
) -> Result<Value, String> {
    let body = token_body(&name)?;
    state
        .write(Method::POST, "/api/v1/agent-tokens", Some(body))
        .await?
        .ok_or_else(|| INVALID_RESPONSE.to_owned())
}

/// null (404) when the token is already gone.
#[tauri::command]
pub async fn revoke_agent_token(
    state: tauri::State<'_, NativeAuth>,
    id: String,
) -> Result<Option<Value>, String> {
    if !valid_id(&id) {
        return Err(INVALID.to_owned());
    }
    Ok(state
        .write(Method::DELETE, &format!("/api/v1/agent-tokens/{id}"), None)
        .await?)
}

fn token_body(name: &str) -> Result<Value, &'static str> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 60 {
        return Err(INVALID);
    }
    Ok(serde_json::json!({ "name": name }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_names_are_trimmed_and_bounded() {
        assert_eq!(token_body("  Codex ").unwrap(), serde_json::json!({ "name": "Codex" }));
        assert_eq!(token_body("   "), Err(INVALID));
        assert_eq!(token_body(&"x".repeat(61)), Err(INVALID));
    }
}
