// Progress (level, streak, badges): one fixed read; the time zone is the only
// input and travels as an encoded query parameter. One fixed write: the level
// whose level-up showed, rebuilt from the typed number.
use crate::auth::NativeAuth;
use reqwest::Method;
use serde_json::{Value, json};

const INVALID: &str = "Check your entry and try again.";
const INVALID_RESPONSE: &str = "The server returned an invalid response.";

/// The ProgressDto for the user, with days in `time_zone`.
#[tauri::command]
pub async fn progress(state: tauri::State<'_, NativeAuth>, time_zone: String) -> Result<Value, String> {
    let path = progress_path(&time_zone).ok_or(INVALID)?;
    state
        .read(&path)
        .await?
        .ok_or_else(|| INVALID_RESPONSE.to_owned())
}

/// This level's level-up showed here; the server keeps the highest, so other devices skip it.
#[tauri::command]
pub async fn level_seen(state: tauri::State<'_, NativeAuth>, level: u32) -> Result<Value, String> {
    state
        .write(Method::POST, "/api/v1/progress/level-seen", Some(json!({ "level": level })))
        .await?
        .ok_or_else(|| INVALID_RESPONSE.to_owned())
}

fn progress_path(time_zone: &str) -> Option<String> {
    if time_zone.is_empty() || time_zone.len() > 64 {
        return None;
    }
    let query = reqwest::Url::parse_with_params("http://x/", [("timeZone", time_zone)]).ok()?;
    Some(format!("/api/v1/progress?{}", query.query().unwrap_or_default()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn progress_path_encodes_the_zone_and_refuses_junk() {
        assert_eq!(
            progress_path("America/Argentina/Buenos_Aires").as_deref(),
            Some("/api/v1/progress?timeZone=America%2FArgentina%2FBuenos_Aires")
        );
        assert_eq!(
            progress_path("x&userId=1").as_deref(),
            Some("/api/v1/progress?timeZone=x%26userId%3D1")
        );
        assert_eq!(progress_path(""), None);
    }
}
