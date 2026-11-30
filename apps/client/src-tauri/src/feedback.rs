use serde::Deserialize;
use tauri_plugin_haptics::{HapticsExt, NotificationFeedbackType};

/// Semantic events only: the webview names what happened, never a pattern,
/// and has no permission for the haptics plugin's own commands.
#[derive(Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum FeedbackEvent {
    TaskCompleted,
    /// A tactile slider crossed one of its steps (Evening review).
    SliderStep,
}

fn pattern(event: FeedbackEvent) -> Option<NotificationFeedbackType> {
    match event {
        FeedbackEvent::TaskCompleted => Some(NotificationFeedbackType::Success),
        // A selection tick (UISelectionFeedbackGenerator), not a notification.
        FeedbackEvent::SliderStep => None,
    }
}

/// Standard iOS haptic (UINotificationFeedbackGenerator); the plugin's desktop
/// build does nothing. Async so it runs off the main thread while the plugin
/// waits for Swift. The client ignores failures; they never fail a task write.
#[tauri::command]
pub async fn feedback(app: tauri::AppHandle, event: FeedbackEvent) -> Result<(), String> {
    let haptics = app.haptics();
    match pattern(event) {
        Some(kind) => haptics.notification_feedback(kind),
        None => haptics.selection_feedback(),
    }
    .map_err(|_| "FEEDBACK_FAILED".to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_semantic_events() {
        let event: FeedbackEvent = serde_json::from_str("\"taskCompleted\"").unwrap();
        assert_eq!(pattern(event), Some(NotificationFeedbackType::Success));
        let step: FeedbackEvent = serde_json::from_str("\"sliderStep\"").unwrap();
        assert_eq!(pattern(step), None);
        assert!(serde_json::from_str::<FeedbackEvent>("\"error\"").is_err());
    }
}
