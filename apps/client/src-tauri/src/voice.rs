// Voice review experiment: Sprout's spoken lines and the Coach's review turns.
// Fixed paths; bodies rebuilt from typed fields (the server validates lengths).
use crate::auth::NativeAuth;
use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// One spoken line is a few hundred KB of MP3; refuse anything far past that.
const MAX_AUDIO_BYTES: usize = 5 * 1024 * 1024;

/// MP3 bytes as a raw IPC response (an ArrayBuffer in the webview).
#[tauri::command]
pub async fn voice_speak(
    state: tauri::State<'_, NativeAuth>,
    text: String,
) -> Result<tauri::ipc::Response, String> {
    let bytes = state
        .bytes(
            Method::POST,
            "/api/v1/voice/speak",
            Some(serde_json::json!({ "text": text })),
            MAX_AUDIO_BYTES,
            "Sprout's voice is not available right now.",
        )
        .await?
        .ok_or("Sprout's voice is not available right now.")?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[derive(Deserialize, Serialize)]
pub struct ReviewTurn {
    sprout: String,
    user: String,
}

/// `{ reply, notes, followUp, message? }`; null (404) without a Coach provider.
#[tauri::command]
pub async fn coach_review_turn(
    state: tauri::State<'_, NativeAuth>,
    step: String,
    mood: u8,
    notes: Vec<String>,
    turns: Vec<ReviewTurn>,
    said: String,
) -> Result<Option<Value>, String> {
    let body = serde_json::json!({ "step": step, "mood": mood, "notes": notes, "turns": turns, "said": said });
    Ok(state
        .write(Method::POST, "/api/v1/coach/review-turn", Some(body))
        .await?)
}

/// `{ keyHint, voiceId, serverVoice }`: the user's own ElevenLabs key never comes back.
#[tauri::command]
pub async fn voice_settings(state: tauri::State<'_, NativeAuth>) -> Result<Option<Value>, String> {
    Ok(state.read("/api/v1/voice/settings").await?)
}

/// A new `api_key`, or `remove_key`, or neither (keeps the key); `voice_id` is always set.
#[tauri::command]
pub async fn save_voice_settings(
    state: tauri::State<'_, NativeAuth>,
    api_key: Option<String>,
    remove_key: bool,
    voice_id: Option<String>,
) -> Result<Option<Value>, String> {
    let mut body = serde_json::json!({ "voiceId": voice_id });
    if remove_key {
        body["apiKey"] = Value::Null;
    } else if let Some(key) = api_key {
        body["apiKey"] = Value::String(key);
    }
    Ok(state
        .write(Method::PUT, "/api/v1/voice/settings", Some(body))
        .await?)
}

/// `{ voices, message? }`: the paying account's voices to pick from.
#[tauri::command]
pub async fn voice_voices(state: tauri::State<'_, NativeAuth>) -> Result<Option<Value>, String> {
    Ok(state.read("/api/v1/voice/voices").await?)
}

/// A voice's free preview clip as raw MP3 bytes.
#[tauri::command]
pub async fn voice_preview(
    state: tauri::State<'_, NativeAuth>,
    voice_id: String,
) -> Result<tauri::ipc::Response, String> {
    const NONE: &str = "This voice has no preview.";
    if voice_id.is_empty()
        || voice_id.len() > 64
        || !voice_id.chars().all(|c| c.is_ascii_alphanumeric())
    {
        return Err(NONE.into());
    }
    let bytes = state
        .bytes(
            Method::GET,
            &format!("/api/v1/voice/voices/{voice_id}/preview"),
            None,
            MAX_AUDIO_BYTES,
            NONE,
        )
        .await?
        .ok_or(NONE)?;
    Ok(tauri::ipc::Response::new(bytes))
}
