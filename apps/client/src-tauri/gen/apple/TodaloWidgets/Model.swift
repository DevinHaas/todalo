// What the widgets read: the snapshot the app writes to the App Group (widgets.rs),
// plus completing a task right from the widget with the app's mirrored session.
import AppIntents
import Foundation
import OSLog
import Security
import SwiftUI
import WidgetKit

let appGroup = "group.app.todalo.client"
let log = Logger(subsystem: "app.todalo.client.widgets", category: "widgets")

private let yesterday: String = {
    let format = DateFormatter()
    format.dateFormat = "yyyy-MM-dd"
    return format.string(from: Calendar.current.date(byAdding: .day, value: -1, to: .now) ?? .now)
}()

struct WidgetTask: Codable, Hashable, Identifiable {
    let id: String
    let title: String
    let due: String?
    let time: String?
    let priority: Int
    /// The due instant as the API knows it (what the app sends when completing).
    var occurrence: String? = nil
}

struct WidgetProject: Codable, Hashable, Identifiable {
    let id: String
    let name: String
    let color: String?
    let count: Int
}

struct WidgetGoal: Codable, Hashable {
    let title: String
    let color: String?
    let progress: Double
}

struct WidgetSeason: Codable, Hashable {
    let name: String
    let daysLeft: Int
    let progress: Double
    let goals: [WidgetGoal]
}

struct Snapshot: Codable {
    var accent: String?
    var today: [WidgetTask]
    var overdue: [WidgetTask]
    var projects: [WidgetProject]
    var season: WidgetSeason?
    var origin: String?

    /// The widget gallery and placeholders: what a day in todalo looks like.
    static let sample = Snapshot(
        accent: nil,
        today: [
            WidgetTask(id: "s3", title: "Plan the week ahead", due: nil, time: "09:00", priority: 2),
            WidgetTask(id: "s4", title: "Buy milk after work", due: nil, time: nil, priority: 4),
            WidgetTask(id: "s5", title: "Call Mia about the trip", due: nil, time: "18:00", priority: 4),
        ],
        overdue: [
            WidgetTask(id: "s1", title: "Finish Q3 budget", due: yesterday, time: nil, priority: 1),
            WidgetTask(id: "s2", title: "Send the invoice", due: yesterday, time: nil, priority: 4),
        ],
        projects: [
            WidgetProject(id: "p1", name: "Work", color: "#4073ff", count: 12),
            WidgetProject(id: "p2", name: "Home", color: "#7ecc49", count: 5),
            WidgetProject(id: "p3", name: "Side project", color: "#af38eb", count: 8),
            WidgetProject(id: "p4", name: "Health", color: "#ff9933", count: 3),
        ],
        season: WidgetSeason(name: "Winter focus", daysLeft: 23, progress: 0.58, goals: [
            WidgetGoal(title: "Ship todalo 1.0", color: "#dc4c3e", progress: 0.7),
            WidgetGoal(title: "Run 3× a week", color: "#7ecc49", progress: 0.45),
            WidgetGoal(title: "Read 6 books", color: "#4073ff", progress: 0.33),
        ]),
        origin: nil
    )
}

enum Store {
    static var file: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)?.appendingPathComponent("widgets.json")
    }

    static func load() -> Snapshot? {
        guard let file, let data = try? Data(contentsOf: file) else { return nil }
        return try? JSONDecoder().decode(Snapshot.self, from: data)
    }

    static func save(_ snapshot: Snapshot) {
        guard let file, let data = try? JSONEncoder().encode(snapshot) else { return }
        try? data.write(to: file, options: .atomic)
    }

    /// The app's session, mirrored into the App Group keychain by widgets.rs.
    static func token(origin: String) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "app.todalo.widget.session",
            kSecAttrAccount as String: origin,
            kSecAttrAccessGroup as String: appGroup,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }
}

/// The circle next to a task: completes it through the API, the same call the app makes.
struct CompleteTaskIntent: AppIntent {
    static var title: LocalizedStringResource = "Complete task"
    static var isDiscoverable = false

    @Parameter(title: "Task") var taskId: String
    @Parameter(title: "Occurrence") var occurrence: String?

    init() {}
    init(task: WidgetTask) {
        taskId = task.id
        occurrence = task.occurrence
    }

    func perform() async throws -> some IntentResult {
        guard var snapshot = Store.load(), let origin = snapshot.origin else { log.error("complete: no snapshot"); return .result() }
        guard let token = Store.token(origin: origin) else { log.error("complete: no session for widget"); return .result() }
        guard var parts = URLComponents(string: "\(origin)/api/v1/tasks/\(taskId)/complete") else { return .result() }
        // A recurring task moves to its next date on this device's calendar.
        parts.queryItems = [URLQueryItem(name: "timeZone", value: TimeZone.current.identifier)]
        guard let url = parts.url else { return .result() }
        let before = snapshot
        // Gone from the widget at once; put back if the server says no.
        snapshot.today.removeAll { $0.id == taskId }
        snapshot.overdue.removeAll { $0.id == taskId }
        Store.save(snapshot)
        var request = URLRequest(url: url, timeoutInterval: 15)
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let body: [String: Any] = ["occurrence": occurrence ?? NSNull(), "operationId": UUID().uuidString.lowercased()]
        request.httpBody = try? JSONSerialization.data(withJSONObject: body)
        let status = ((try? await URLSession.shared.data(for: request))?.1 as? HTTPURLResponse)?.statusCode ?? 0
        let ok = (200..<300).contains(status)
        log.info("complete: status \(status, privacy: .public)")
        if !ok { Store.save(before) }
        return .result()
    }
}

struct Entry: TimelineEntry {
    let date: Date
    let snapshot: Snapshot
    /// No snapshot yet: the app hasn't run, or the account signed out.
    let empty: Bool
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: .now, snapshot: .sample, empty: false) }

    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : current())
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        // The app reloads on every change; this only rolls "today" over after midnight.
        let midnight = Calendar.current.startOfDay(for: .now.addingTimeInterval(86_400))
        completion(Timeline(entries: [current()], policy: .after(min(midnight, .now.addingTimeInterval(3_600)))))
    }

    private func current() -> Entry {
        if let snapshot = Store.load() { return Entry(date: .now, snapshot: snapshot, empty: false) }
        return Entry(date: .now, snapshot: Snapshot(accent: nil, today: [], overdue: [], projects: [], season: nil, origin: nil), empty: true)
    }
}

extension Color {
    init(hex: String?, fallback: Color) {
        guard let hex, hex.count == 7, hex.hasPrefix("#"), let value = UInt32(hex.dropFirst(), radix: 16) else { self = fallback; return }
        self = Color(red: Double((value >> 16) & 0xff) / 255, green: Double((value >> 8) & 0xff) / 255, blue: Double(value & 0xff) / 255)
    }
    static let todaloRed = Color(red: 0.86, green: 0.30, blue: 0.24)
}

extension Snapshot {
    var accentColor: Color { Color(hex: accent, fallback: .todaloRed) }
}

/// A deep link the app's links.rs accepts: app.todalo.client://open/<view>.
func open(_ view: String) -> URL { URL(string: "app.todalo.client://open/\(view)")! }

/// "Yesterday", "22 Nov", "Tomorrow", a time, or nothing for today.
func dueLabel(_ task: WidgetTask) -> String? {
    guard let due = task.due else { return task.time }
    let parser = DateFormatter()
    parser.dateFormat = "yyyy-MM-dd"
    guard let date = parser.date(from: due) else { return task.time }
    let calendar = Calendar.current
    if calendar.isDateInToday(date) { return task.time }
    if calendar.isDateInYesterday(date) { return "Yesterday" }
    if calendar.isDateInTomorrow(date) { return "Tomorrow" }
    return date.formatted(.dateTime.day().month(.abbreviated))
}
