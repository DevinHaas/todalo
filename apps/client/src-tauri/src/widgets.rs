// Home Screen widgets (gen/apple/TodaloWidgets). The webview sends a typed snapshot of
// what the widgets show (Today, projects, the season); Rust writes it to the App Group
// container, mirrors the session into the App Group's keychain so the widget can check
// tasks off itself, and asks WidgetKit to reload. iOS only for now (Mac widgets next).
use serde::{Deserialize, Serialize};

use crate::auth::NativeAuth;

/// The App Group both the app and the widget extension are entitled to.
#[cfg(target_os = "ios")]
const GROUP: &str = "group.app.todalo.client";
/// The widget's copy of the session: separate from the app's own item, so the app's
/// sign-in never depends on the App Group.
#[cfg(target_os = "ios")]
const WIDGET_SERVICE: &str = "app.todalo.widget.session";

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WidgetTask {
    id: String,
    title: String,
    /// YYYY-MM-DD; also the occurrence sent when completing.
    due: Option<String>,
    time: Option<String>,
    priority: u8,
    /// The due instant as the API knows it, sent back when the widget completes the task.
    occurrence: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WidgetProject {
    id: String,
    name: String,
    color: Option<String>,
    count: u32,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WidgetGoal {
    title: String,
    color: Option<String>,
    /// 0..1
    progress: f32,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WidgetSeason {
    name: String,
    days_left: u32,
    /// 0..1, time elapsed in the season.
    progress: f32,
    goals: Vec<WidgetGoal>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WidgetSnapshot {
    /// #rrggbb, the account's accent.
    accent: Option<String>,
    today: Vec<WidgetTask>,
    overdue: Vec<WidgetTask>,
    projects: Vec<WidgetProject>,
    season: Option<WidgetSeason>,
}

/// What the widget reads: the snapshot plus the API origin to complete tasks against.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Stored<'a> {
    #[serde(flatten)]
    snapshot: &'a WidgetSnapshot,
    origin: String,
    updated_at: u64,
}

#[tauri::command]
pub fn update_widgets(state: tauri::State<'_, NativeAuth>, snapshot: WidgetSnapshot) -> Result<(), String> {
    let origin = state.origin()?;
    let stored = Stored {
        snapshot: &snapshot,
        origin,
        updated_at: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|time| time.as_secs())
            .unwrap_or(0),
    };
    let json = serde_json::to_vec(&stored).map_err(|_| "The widgets could not be updated.")?;
    platform::publish(&stored.origin, &json)
}

/// Sign-out: the widgets forget the account and its session.
pub fn clear(origin: &str) {
    platform::clear(origin);
}

#[cfg(target_os = "ios")]
mod platform {
    use super::{GROUP, WIDGET_SERVICE};
    use crate::credentials;
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send};
    use security_framework::passwords::{
        PasswordOptions, delete_generic_password_options, set_generic_password_options,
    };
    use std::ffi::CString;
    use std::path::PathBuf;

    unsafe extern "C" {
        fn dlsym(handle: *mut std::ffi::c_void, symbol: *const std::ffi::c_char) -> *mut std::ffi::c_void;
    }

    /// WidgetCenter is Swift-only: gen/apple/Sources/todalo-client/WidgetReload.swift exports
    /// `todalo_reload_widgets`. Looked up at run time, as the Rust library also links on its own.
    fn reload() {
        const RTLD_DEFAULT: *mut std::ffi::c_void = -2isize as *mut std::ffi::c_void;
        // SAFETY: dlsym with a NUL-terminated name; the symbol, when present, is `extern "C" fn()`.
        unsafe {
            let symbol = dlsym(RTLD_DEFAULT, c"todalo_reload_widgets".as_ptr());
            if !symbol.is_null() {
                let reload: extern "C" fn() = std::mem::transmute(symbol);
                reload();
            }
        }
    }

    fn container() -> Option<PathBuf> {
        let group = CString::new(GROUP).ok()?;
        // SAFETY: plain Foundation calls with a NUL-terminated UTF-8 string.
        unsafe {
            let manager: Retained<AnyObject> = msg_send![class!(NSFileManager), defaultManager];
            let id: Retained<AnyObject> = msg_send![class!(NSString), stringWithUTF8String: group.as_ptr()];
            let url: Option<Retained<AnyObject>> = msg_send![&manager, containerURLForSecurityApplicationGroupIdentifier: &*id];
            let path: Option<Retained<AnyObject>> = msg_send![&url?, path];
            let utf8: *const std::ffi::c_char = msg_send![&path?, UTF8String];
            (!utf8.is_null()).then(|| PathBuf::from(std::ffi::CStr::from_ptr(utf8).to_string_lossy().into_owned()))
        }
    }

    fn widget_item(origin: &str) -> PasswordOptions {
        let mut options = PasswordOptions::new_generic_password(WIDGET_SERVICE, origin);
        options.set_access_synchronized(Some(false));
        options.set_access_group(GROUP);
        options
    }

    pub(super) fn publish(origin: &str, json: &[u8]) -> Result<(), String> {
        let path = container().ok_or("The widgets are unavailable on this device.")?.join("widgets.json");
        std::fs::write(&path, json).map_err(|_| "The widgets could not be updated.")?;
        // Mirror the session for the widget's "complete" button; a missing session only
        // means the widget opens the app instead.
        if let Ok(Some(token)) = credentials::read(origin) {
            let _ = delete_generic_password_options(widget_item(origin));
            let _ = set_generic_password_options(token.as_bytes(), widget_item(origin));
        }
        reload();
        Ok(())
    }

    pub(super) fn clear(origin: &str) {
        let _ = delete_generic_password_options(widget_item(origin));
        if let Some(path) = container() {
            let _ = std::fs::remove_file(path.join("widgets.json"));
        }
        reload();
    }
}

#[cfg(not(target_os = "ios"))]
mod platform {
    // ponytail: Mac widgets come next (an extension embedded by the App Store recipe).
    pub(super) fn publish(_origin: &str, _json: &[u8]) -> Result<(), String> {
        Ok(())
    }
    pub(super) fn clear(_origin: &str) {}
}
