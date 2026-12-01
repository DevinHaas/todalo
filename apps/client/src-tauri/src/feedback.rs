use serde::Deserialize;
use tauri_plugin_haptics::{HapticsExt, ImpactFeedbackStyle, NotificationFeedbackType};

/// Semantic events only: the webview names what happened, never a pattern,
/// and has no permission for the haptics plugin's own commands.
#[derive(Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum FeedbackEvent {
    TaskCompleted,
    /// A tactile slider crossed one of its steps (Evening review).
    SliderStep,
    /// A tab in the bottom bar was chosen.
    TabChanged,
    /// A finger came down on the + button: the first snap.
    Press,
    /// The + slid past one of the track's notches on the way to the Coach (early ones).
    SlideStep,
    /// The same, near the end of the track: a firmer notch.
    SlideStepNear,
    /// The + reached the end of the track: the Coach opens.
    Morph,
    /// The finger let go of the + (opened or sprung back): the closing snap.
    Release,
    /// Ramble understood a new task and it dropped into the list.
    TaskStaged,
}

#[derive(Debug, PartialEq)]
enum Pattern {
    Notification(NotificationFeedbackType),
    Impact(ImpactFeedbackStyle),
    Selection,
}

fn pattern(event: FeedbackEvent) -> Pattern {
    match event {
        FeedbackEvent::TaskCompleted => Pattern::Notification(NotificationFeedbackType::Success),
        // A selection tick (UISelectionFeedbackGenerator), not a notification.
        FeedbackEvent::SliderStep => Pattern::Selection,
        FeedbackEvent::TabChanged => Pattern::Selection,
        FeedbackEvent::Press => Pattern::Impact(ImpactFeedbackStyle::Medium),
        FeedbackEvent::SlideStep => Pattern::Impact(ImpactFeedbackStyle::Soft),
        FeedbackEvent::SlideStepNear => Pattern::Impact(ImpactFeedbackStyle::Light),
        FeedbackEvent::Morph => Pattern::Impact(ImpactFeedbackStyle::Heavy),
        FeedbackEvent::Release => Pattern::Impact(ImpactFeedbackStyle::Rigid),
        FeedbackEvent::TaskStaged => Pattern::Impact(ImpactFeedbackStyle::Light),
    }
}

/// Standard iOS haptics (UIFeedbackGenerator); the plugin's desktop build does
/// nothing. Async so it runs off the main thread while the plugin waits for
/// Swift. The client ignores failures; they never fail the action behind them.
#[tauri::command]
pub async fn feedback(app: tauri::AppHandle, event: FeedbackEvent) -> Result<(), String> {
    let haptics = app.haptics();
    match pattern(event) {
        Pattern::Notification(kind) => haptics.notification_feedback(kind),
        Pattern::Impact(style) => haptics.impact_feedback(style),
        Pattern::Selection => haptics.selection_feedback(),
    }
    .map_err(|_| "FEEDBACK_FAILED".to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_semantic_events() {
        let event: FeedbackEvent = serde_json::from_str("\"taskCompleted\"").unwrap();
        assert_eq!(pattern(event), Pattern::Notification(NotificationFeedbackType::Success));
        let event: FeedbackEvent = serde_json::from_str("\"morph\"").unwrap();
        assert_eq!(pattern(event), Pattern::Impact(ImpactFeedbackStyle::Heavy));
        let event: FeedbackEvent = serde_json::from_str("\"taskStaged\"").unwrap();
        assert_eq!(pattern(event), Pattern::Impact(ImpactFeedbackStyle::Light));
        let step: FeedbackEvent = serde_json::from_str("\"sliderStep\"").unwrap();
        assert_eq!(pattern(step), Pattern::Selection);
        assert!(serde_json::from_str::<FeedbackEvent>("\"error\"").is_err());
    }
}
