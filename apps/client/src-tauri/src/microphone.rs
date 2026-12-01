// Microphone permission for Ramble and onboarding. WebKit is told to allow the
// microphone (lib.rs `on_permission_request`), so the OS (TCC) is the only gate:
// this reads and requests it through AVCaptureDevice, the system's real answer.
use serde::Serialize;

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum MicAccess {
    Granted,
    Denied,
    /// Never asked: requesting shows the system prompt.
    Prompt,
    /// Blocked by parental controls or a profile; the user can't change it.
    Restricted,
}

/// `request` shows the system prompt when the user was never asked; otherwise only reads.
#[tauri::command]
pub async fn microphone_access(request: bool) -> MicAccess {
    platform::access(request).await
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
mod platform {
    use super::MicAccess;
    use block2::RcBlock;
    use objc2::runtime::{AnyObject, Bool};
    use objc2::{class, msg_send};

    #[link(name = "AVFoundation", kind = "framework")]
    unsafe extern "C" {
        static AVMediaTypeAudio: *const AnyObject;
    }

    /// AVAuthorizationStatus: 0 not determined, 1 restricted, 2 denied, 3 authorized.
    fn status() -> isize {
        // SAFETY: class method taking the framework's NSString media-type constant.
        unsafe { msg_send![class!(AVCaptureDevice), authorizationStatusForMediaType: &*AVMediaTypeAudio] }
    }

    pub(super) async fn access(request: bool) -> MicAccess {
        match status() {
            3 => MicAccess::Granted,
            2 => MicAccess::Denied,
            1 => MicAccess::Restricted,
            _ if !request => MicAccess::Prompt,
            _ => {
                let (tx, mut rx) = tauri::async_runtime::channel::<bool>(1);
                {
                    let answered = RcBlock::new(move |granted: Bool| {
                        let _ = tx.try_send(granted.as_bool());
                    });
                    // SAFETY: NSString constant and a (BOOL) block, which AVFoundation copies and
                    // calls once on an arbitrary queue. Scoped: the block isn't Send across the await.
                    let _: () = unsafe {
                        msg_send![class!(AVCaptureDevice), requestAccessForMediaType: &*AVMediaTypeAudio, completionHandler: &*answered]
                    };
                }
                match rx.recv().await {
                    Some(true) => MicAccess::Granted,
                    _ => MicAccess::Denied,
                }
            }
        }
    }
}

#[cfg(not(any(target_os = "macos", target_os = "ios")))]
mod platform {
    use super::MicAccess;
    // ponytail: other platforms leave it to the webview's getUserMedia prompt.
    pub(super) async fn access(_request: bool) -> MicAccess {
        MicAccess::Prompt
    }
}
