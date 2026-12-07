// Goals ticket 27: APNs registration so the server can push accountability
// nudges while the app is closed. tao owns the app delegate, so its class gains
// the two token callbacks at runtime (never replacing ones it already has); the
// answer reaches the waiting command through a watch channel and stays in memory.
use crate::{auth::NativeAuth, calendar::valid_zone};
use reqwest::Method;
use serde_json::{Value, json};
use std::time::Duration;

const INVALID: &str = "Check your entry and try again.";
const SIGN_IN: &str = "Please sign in again.";

/// Saves this device's APNs token with the account (`PUT /api/v1/push`, 204).
/// False without a token (other platforms, no push entitlement, no answer in
/// 10 s), when signed out, or when the server has no push route (404).
#[tauri::command]
pub async fn register_push(
    app: tauri::AppHandle,
    state: tauri::State<'_, NativeAuth>,
    time_zone: String,
) -> Result<bool, String> {
    let Some(token) = device_token(&app, Duration::from_secs(10)).await else {
        return Ok(false);
    };
    let body = register_body(&token, &time_zone)?;
    match state.write(Method::PUT, "/api/v1/push", Some(body)).await {
        Ok(saved) => Ok(saved.is_some()),
        Err(SIGN_IN) => Ok(false),
        Err(error) => Err(error.to_owned()),
    }
}

/// Removes this device's token before sign-out (`DELETE /api/v1/push`). Best
/// effort, never an error, and 2.5 s in all: the webview stops waiting at 3 s
/// and revokes the session, after which the DELETE could not authenticate.
#[tauri::command]
pub async fn unregister_push(
    app: tauri::AppHandle,
    state: tauri::State<'_, NativeAuth>,
) -> Result<(), String> {
    let unregister = async {
        let token = device_token(&app, Duration::from_secs(1)).await;
        if let Some(token) = token.filter(|token| valid_token(token)) {
            let body = json!({ "token": token });
            let _ = state
                .write(Method::DELETE, "/api/v1/push", Some(body))
                .await;
        }
    };
    let _ = tokio::time::timeout(Duration::from_millis(2500), unregister).await;
    Ok(())
}

fn register_body(token: &str, time_zone: &str) -> Result<Value, &'static str> {
    if !valid_token(token) || !valid_zone(time_zone) {
        return Err(INVALID);
    }
    Ok(json!({
        "kind": "apns",
        "token": token,
        "environment": if cfg!(debug_assertions) { "development" } else { "production" },
        "timeZone": time_zone,
    }))
}

/// Lowercase hex as `apple::hex` writes it; APNs tokens are 32 bytes today.
fn valid_token(token: &str) -> bool {
    (64..=200).contains(&token.len())
        && token
            .bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

#[cfg(not(any(target_os = "macos", target_os = "ios")))]
async fn device_token(_: &tauri::AppHandle, _: Duration) -> Option<String> {
    None
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
use apple::device_token;

#[cfg(any(target_os = "macos", target_os = "ios"))]
mod apple {
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
    use objc2::{class, msg_send, sel};
    use std::ffi::{CStr, c_char, c_void};
    use std::sync::LazyLock;
    use std::time::Duration;
    use tokio::sync::watch;

    /// This run's last APNs answer: the token, or None before one or after a failure.
    static TOKEN: LazyLock<watch::Sender<Option<String>>> =
        LazyLock::new(|| watch::channel(None).0);

    /// `application:didRegister…:` and `application:didFail…:` (self, _cmd, app, NSData/NSError).
    type Callback = extern "C-unwind" fn(&AnyObject, Sel, &AnyObject, Option<&AnyObject>);

    /// The remembered token, else asks APNs on the main thread and waits up to `wait`.
    pub async fn device_token(app: &tauri::AppHandle, wait: Duration) -> Option<String> {
        #[cfg(target_os = "macos")]
        alerts::APP.get_or_init(|| app.clone());
        let known = TOKEN.borrow().clone();
        if known.is_some() {
            return known;
        }
        // Subscribed (current value seen) before asking, so a fast answer is not missed.
        let mut answer = TOKEN.subscribe();
        app.run_on_main_thread(register).ok()?;
        tokio::time::timeout(wait, answer.changed())
            .await
            .ok()?
            .ok()?;
        answer.borrow().clone()
    }

    fn register() {
        if !bundled_app() {
            deliver(None);
            return;
        }
        #[cfg(target_os = "macos")]
        let class = class!(NSApplication);
        #[cfg(target_os = "ios")]
        let class = class!(UIApplication);
        // SAFETY: on the main thread (run_on_main_thread); a plain singleton getter.
        let app: Retained<AnyObject> = unsafe { msg_send![class, sharedApplication] };
        // SAFETY: main thread; a plain getter for tao's app delegate.
        let delegate: Option<Retained<AnyObject>> = unsafe { msg_send![&app, delegate] };
        let Some(delegate) = delegate else {
            deliver(None);
            return;
        };
        let class = delegate.class();
        add(
            class,
            sel!(application:didRegisterForRemoteNotificationsWithDeviceToken:),
            registered,
        );
        add(
            class,
            sel!(application:didFailToRegisterForRemoteNotificationsWithError:),
            failed,
        );
        #[cfg(target_os = "macos")]
        alerts::setup();
        // SAFETY: main thread; the answer arrives through the delegate methods above.
        let _: () = unsafe { msg_send![&app, registerForRemoteNotifications] };
    }

    /// Outside a bundled .app (the bare `tauri dev` binary) UNUserNotificationCenter
    /// throws ("bundleProxyForCurrentProcess is nil") and APNs cannot answer.
    fn bundled_app() -> bool {
        // SAFETY: plain NSBundle getters; `UTF8String` lives as long as `path`, held here.
        unsafe {
            let bundle: Retained<AnyObject> = msg_send![class!(NSBundle), mainBundle];
            let id: Option<Retained<AnyObject>> = msg_send![&bundle, bundleIdentifier];
            let path: Option<Retained<AnyObject>> = msg_send![&bundle, bundlePath];
            let Some(path) = path.filter(|_| id.is_some()) else {
                return false;
            };
            let utf8: *const c_char = msg_send![&path, UTF8String];
            !utf8.is_null() && CStr::from_ptr(utf8).to_bytes().ends_with(b".app")
        }
    }

    /// macOS only: the notification plugin's desktop side (NSUserNotification) never asks
    /// for alert permission or presents pushes while frontmost. iOS leaves both to the
    /// plugin, which owns the UNUserNotificationCenter delegate there.
    #[cfg(target_os = "macos")]
    mod alerts {
        use block2::{Block, RcBlock};
        use objc2::rc::Retained;
        use objc2::runtime::{AnyObject, AnyProtocol, Bool, ClassBuilder, Sel};
        use objc2::{class, msg_send, sel};
        use std::ffi::{CStr, c_char};
        use std::sync::{Once, OnceLock};
        use tauri::Manager;

        /// For taps: the webview hears `todalo:notification-open` with the push's `url` (ritual-screens.tsx).
        pub(super) static APP: OnceLock<tauri::AppHandle> = OnceLock::new();

        #[link(name = "UserNotifications", kind = "framework")]
        unsafe extern "C" {}

        /// UNAuthorizationOptions badge | sound | alert.
        const BADGE_SOUND_ALERT: usize = 0b111;
        /// UNNotificationPresentationOptions sound | list | banner.
        const SOUND_LIST_BANNER: usize = (1 << 1) | (1 << 3) | (1 << 4);

        /// Main thread inside a bundled .app (checked by `register`), once per run.
        pub(super) fn setup() {
            static ONCE: Once = Once::new();
            ONCE.call_once(|| {
                // SAFETY: main thread in a bundled .app, where this getter does not throw.
                let center: Retained<AnyObject> =
                    unsafe { msg_send![class!(UNUserNotificationCenter), currentNotificationCenter] };
                let answered = RcBlock::new(|_: Bool, _: *mut AnyObject| {});
                // SAFETY: NSUInteger options and a (BOOL, NSError *) block, which the center copies.
                let _: () = unsafe {
                    msg_send![&center, requestAuthorizationWithOptions: BADGE_SOUND_ALERT, completionHandler: &*answered]
                };
                // SAFETY: plain getter.
                let current: Option<Retained<AnyObject>> = unsafe { msg_send![&center, delegate] };
                if current.is_some() {
                    return;
                }
                let Some(mut builder) = ClassBuilder::new(c"TodaloPushPresenter", class!(NSObject))
                else {
                    return;
                };
                if let Some(protocol) = AnyProtocol::get(c"UNUserNotificationCenterDelegate") {
                    builder.add_protocol(protocol);
                }
                let sel = sel!(userNotificationCenter:willPresentNotification:withCompletionHandler:);
                // SAFETY: `present` has the selector's (self, _cmd, center, notification, handler) signature.
                unsafe { builder.add_method(sel, present as extern "C-unwind" fn(_, _, _, _, _)) };
                let sel = sel!(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:);
                // SAFETY: `tapped` has the selector's (self, _cmd, center, response, handler) signature.
                unsafe { builder.add_method(sel, tapped as extern "C-unwind" fn(_, _, _, _, _)) };
                let class = builder.register();
                // SAFETY: `new` on the class just registered.
                let presenter: Retained<AnyObject> = unsafe { msg_send![class, new] };
                // SAFETY: main thread; the delegate is weak, so `presenter` is leaked below.
                let _: () = unsafe { msg_send![&center, setDelegate: &*presenter] };
                // ponytail: one presenter for the process's life. It is set when the webview registers
                // for push, so a tap that launches a closed app only opens it (Today shows the ritual).
                std::mem::forget(presenter);
            });
        }

        extern "C-unwind" fn present(
            _: &AnyObject,
            _: Sel,
            _: &AnyObject,
            _: &AnyObject,
            handler: &Block<dyn Fn(usize)>,
        ) {
            handler.call((SOUND_LIST_BANNER,));
        }

        extern "C-unwind" fn tapped(
            _: &AnyObject,
            _: Sel,
            _: &AnyObject,
            response: &AnyObject,
            handler: &Block<dyn Fn()>,
        ) {
            let window = APP.get().and_then(|app| app.get_webview_window("main"));
            if let (Some(url), Some(window)) = (push_url(response), window) {
                // A window event like the app's own (no event capability): ritual-screens.tsx navigates.
                let detail = serde_json::to_string(&url).unwrap_or_default();
                let _ = window.eval(format!("window.dispatchEvent(new CustomEvent('todalo:notification-open',{{detail:{detail}}}))"));
            }
            handler.call(());
        }

        /// The payload's `url`, an in-app path ("/today?ritual=checkIn"), else None.
        fn push_url(response: &AnyObject) -> Option<String> {
            // SAFETY: UNNotificationResponse → notification → request → content → userInfo, plain
            // getters; `UTF8String` is read while `value` is held.
            unsafe {
                let notification: Retained<AnyObject> = msg_send![response, notification];
                let request: Retained<AnyObject> = msg_send![&notification, request];
                let content: Retained<AnyObject> = msg_send![&request, content];
                let info: Retained<AnyObject> = msg_send![&content, userInfo];
                let key: Retained<AnyObject> = msg_send![class!(NSString), stringWithUTF8String: c"url".as_ptr()];
                let value: Option<Retained<AnyObject>> = msg_send![&info, objectForKey: &*key];
                let value = value?;
                let string: Bool = msg_send![&value, isKindOfClass: class!(NSString)];
                if !string.as_bool() {
                    return None;
                }
                let utf8: *const c_char = msg_send![&value, UTF8String];
                let url = (!utf8.is_null()).then(|| CStr::from_ptr(utf8).to_string_lossy().into_owned())?;
                in_app(&url).then_some(url)
            }
        }

        /// Same-origin paths only, as public/sw.js allows: never another site or scheme.
        pub(super) fn in_app(url: &str) -> bool {
            url.starts_with('/') && !url.starts_with("//") && !url.contains('\\') && url.len() <= 300
        }
    }

    /// Adds `callback` once; a class (or superclass) that already answers `sel` keeps its own.
    fn add(class: &AnyClass, sel: Sel, callback: Callback) {
        if class.instance_method(sel).is_some() {
            return;
        }
        // SAFETY: an IMP is an untyped function pointer; the runtime calls it with Callback's arguments.
        let imp = unsafe { std::mem::transmute::<Callback, Imp>(callback) };
        let class = std::ptr::from_ref(class).cast_mut();
        // SAFETY: main thread; "v@:@@" is Callback's signature and the class is registered.
        unsafe { objc2::ffi::class_addMethod(class, sel, imp, c"v@:@@".as_ptr()) };
    }

    extern "C-unwind" fn registered(
        _: &AnyObject,
        _: Sel,
        _: &AnyObject,
        data: Option<&AnyObject>,
    ) {
        let Some(data) = data else {
            deliver(None);
            return;
        };
        // SAFETY: `data` is the NSData APNs passes; `bytes` holds `length` bytes during this call.
        let bytes = unsafe {
            let length: usize = msg_send![data, length];
            let bytes: *const c_void = msg_send![data, bytes];
            if bytes.is_null() {
                &[][..]
            } else {
                std::slice::from_raw_parts(bytes.cast::<u8>(), length)
            }
        };
        deliver(Some(hex(bytes)).filter(|token| !token.is_empty()));
    }

    extern "C-unwind" fn failed(_: &AnyObject, _: Sel, _: &AnyObject, _: Option<&AnyObject>) {
        deliver(None);
    }

    fn deliver(token: Option<String>) {
        TOKEN.send_replace(token);
    }

    pub(super) fn hex(bytes: &[u8]) -> String {
        bytes.iter().map(|byte| format!("{byte:02x}")).collect()
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use objc2::runtime::ClassBuilder;

        /// A tapped push may only move the webview within todalo.
        #[cfg(target_os = "macos")]
        #[test]
        fn taps_open_in_app_paths_only() {
            assert!(alerts::in_app("/today?ritual=checkIn"));
            assert!(alerts::in_app("/tasks/a%2Fb"));
            for url in ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", ""] {
                assert!(!alerts::in_app(url), "{url}");
            }
        }

        /// The runtime glue on a stand-in delegate: added once, never clobbered, both answers delivered.
        #[test]
        fn delegate_callbacks_deliver_the_token() {
            // The test binary is a bare executable like `tauri dev`'s: no APNs or UN calls.
            assert!(!bundled_app());
            let class = ClassBuilder::new(c"TodaloPushTestDelegate", class!(NSObject))
                .unwrap()
                .register();
            let did_register = sel!(application:didRegisterForRemoteNotificationsWithDeviceToken:);
            let did_fail = sel!(application:didFailToRegisterForRemoteNotificationsWithError:);
            add(class, did_register, registered);
            add(class, did_register, failed);
            add(class, did_fail, failed);
            // SAFETY: test-only messages to Foundation and the class registered above.
            unsafe {
                let delegate: Retained<AnyObject> = msg_send![class, new];
                let bytes = [0xab_u8, 0x01];
                let data: Retained<AnyObject> = msg_send![class!(NSData), dataWithBytes: bytes.as_ptr().cast::<c_void>(), length: bytes.len()];
                let _: () = msg_send![&delegate, application: &*delegate, didRegisterForRemoteNotificationsWithDeviceToken: &*data];
                assert_eq!(TOKEN.borrow().as_deref(), Some("ab01"));
                let _: () = msg_send![&delegate, application: &*delegate, didFailToRegisterForRemoteNotificationsWithError: &*data];
                assert_eq!(TOKEN.borrow().as_deref(), None);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TOKEN: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    #[cfg(any(target_os = "macos", target_os = "ios"))]
    #[test]
    fn device_tokens_are_lowercase_hex_of_the_bytes() {
        assert_eq!(apple::hex(&[0x00, 0x0f, 0xa0, 0xff]), "000fa0ff");
        let bytes: Vec<u8> = (0..32).map(|i| (i % 16) * 0x11).collect();
        assert!(valid_token(&apple::hex(&bytes)));
    }

    #[test]
    fn push_bodies_carry_a_checked_token_and_zone() {
        assert_eq!(
            register_body(TOKEN, "Europe/Zurich").unwrap(),
            json!({
                "kind": "apns",
                "token": TOKEN,
                "environment": if cfg!(debug_assertions) { "development" } else { "production" },
                "timeZone": "Europe/Zurich",
            })
        );
        assert_eq!(register_body(&TOKEN[..62], "UTC"), Err(INVALID));
        assert_eq!(register_body(&"a".repeat(202), "UTC"), Err(INVALID));
        assert_eq!(register_body(&TOKEN.to_uppercase(), "UTC"), Err(INVALID));
        assert_eq!(register_body(&format!("{TOKEN}\"x"), "UTC"), Err(INVALID));
        assert_eq!(register_body(TOKEN, ""), Err(INVALID));
        assert_eq!(register_body(TOKEN, &"x".repeat(65)), Err(INVALID));
        assert!(valid_token(&"f".repeat(200)));
    }
}
