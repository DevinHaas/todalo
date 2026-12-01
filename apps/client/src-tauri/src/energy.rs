// Goals ticket 26: Energy ratings. A fixed path; the body is rebuilt from one
// checked ID and one of two ratings (or none, which clears it).
use crate::auth::NativeAuth;
use crate::reads::valid_id;
use reqwest::Method;
use serde_json::Value;

const INVALID: &str = "Check your entry and try again.";
const INVALID_RESPONSE: &str = "The server returned an invalid response.";

/// `{ ratings }` from the last 90 days.
#[tauri::command]
pub async fn energy_ratings(state: tauri::State<'_, NativeAuth>) -> Result<Value, String> {
    state
        .read("/api/v1/energy")
        .await?
        .ok_or_else(|| INVALID_RESPONSE.to_owned())
}

/// `{ ratings }`; null (404) when the task or event is gone.
#[tauri::command]
pub async fn rate_energy(
    state: tauri::State<'_, NativeAuth>,
    task_id: Option<String>,
    event_id: Option<String>,
    rating: Option<String>,
) -> Result<Option<Value>, String> {
    let body = energy_body(task_id, event_id, rating)?;
    Ok(state
        .write(Method::PUT, "/api/v1/energy", Some(body))
        .await?)
}

fn energy_body(
    task_id: Option<String>,
    event_id: Option<String>,
    rating: Option<String>,
) -> Result<Value, &'static str> {
    if let Some(rating) = &rating {
        if rating != "energizing" && rating != "draining" {
            return Err(INVALID);
        }
    }
    match (task_id, event_id) {
        (Some(id), None) if valid_id(&id) => {
            Ok(serde_json::json!({ "taskId": id, "rating": rating }))
        }
        (None, Some(id)) if valid_id(&id) => {
            Ok(serde_json::json!({ "eventId": id, "rating": rating }))
        }
        _ => Err(INVALID),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn energy_bodies_carry_one_plain_id_and_a_known_rating() {
        assert_eq!(
            energy_body(Some("t-1".into()), None, Some("draining".into())).unwrap(),
            serde_json::json!({ "taskId": "t-1", "rating": "draining" })
        );
        assert_eq!(
            energy_body(None, Some("e-1".into()), None).unwrap(),
            serde_json::json!({ "eventId": "e-1", "rating": null })
        );
        assert_eq!(
            energy_body(Some("t".into()), None, Some("tired".into())),
            Err(INVALID)
        );
        assert_eq!(energy_body(Some("../x".into()), None, None), Err(INVALID));
        assert_eq!(
            energy_body(Some("t".into()), Some("e".into()), None),
            Err(INVALID)
        );
        assert_eq!(energy_body(None, None, None), Err(INVALID));
    }
}
