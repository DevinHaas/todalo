import UserNotifications

/// Adds the picture a push names (`image`, the server's nudgeMessage) before iOS shows it: a
/// thumbnail on the banner, large when expanded. The pictures ship here (public/notifications),
/// so a push never makes the phone download anything. Without one, the push shows as sent.
final class NotificationService: UNNotificationServiceExtension {
  override func didReceive(_ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
    guard let content = request.content.mutableCopy() as? UNMutableNotificationContent,
          let name = content.userInfo["image"] as? String,
          name.range(of: "^[a-z-]{1,30}$", options: .regularExpression) != nil,
          let picture = Bundle.main.url(forResource: name, withExtension: "jpg")
    else { return contentHandler(request.content) }
    // An attachment moves its file into the notification store: attach a copy.
    let copy = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).jpg")
    if (try? FileManager.default.copyItem(at: picture, to: copy)) != nil,
       let attachment = try? UNNotificationAttachment(identifier: name, url: copy) {
      content.attachments = [attachment]
    }
    contentHandler(content)
  }
}
