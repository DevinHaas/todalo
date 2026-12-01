// todalo's widget collection: Today (check off in place), Add task, Ramble, Jump to,
// Projects and Season. Taps open the app through app.todalo.client://open/<view>.
import AppIntents
import SwiftUI
import WidgetKit

@main
struct TodaloWidgets: WidgetBundle {
    var body: some Widget {
        TodayWidget()
        AddTaskWidget()
        RambleWidget()
        JumpWidget()
        ProjectsWidget()
        SeasonWidget()
    }
}

// MARK: - Shared pieces

private struct Header: View {
    let title: String
    let count: Int?
    let accent: Color
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(title).font(.headline.weight(.bold)).foregroundStyle(accent)
            if let count { Text("\(count)").font(.caption).foregroundStyle(.secondary) }
        }
    }
}

private struct SignedOut: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("todalo").font(.headline.weight(.bold)).foregroundStyle(Color.todaloRed)
            Text("Open todalo to sign in.").font(.caption).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

private struct TaskRow: View {
    let task: WidgetTask
    let overdue: Bool
    let compact: Bool
    var body: some View {
        HStack(spacing: 10) {
            Button(intent: CompleteTaskIntent(task: task)) {
                Image(systemName: "circle")
                    .font(.system(size: compact ? 17 : 19, weight: .regular))
                    .foregroundStyle(task.priority == 1 ? Color.red : task.priority == 2 ? .orange : task.priority == 3 ? .blue : .secondary)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Complete \(task.title)")
            Text(task.title).font(compact ? .footnote : .subheadline).lineLimit(1)
            Spacer(minLength: 4)
            if let label = dueLabel(task) {
                Text(label).font(.caption).foregroundStyle(overdue ? Color.red : .secondary)
            }
        }
    }
}

private extension View {
    func widgetCard() -> some View { containerBackground(for: .widget) { Color(uiColor: .systemBackground) } }
}

// MARK: - Today

struct TodayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "today", provider: Provider()) { entry in TodayView(entry: entry).widgetCard() }
            .configurationDisplayName("Today")
            .description("Today's tasks. Check them off right here.")
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

struct TodayView: View {
    let entry: Entry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        let snapshot = entry.snapshot
        let accent = snapshot.accentColor
        let count = snapshot.today.count + snapshot.overdue.count
        if entry.empty { SignedOut() } else {
            switch family {
            case .systemSmall:
                VStack(alignment: .leading, spacing: 8) {
                    Header(title: "Today", count: count, accent: accent)
                    ForEach((snapshot.overdue + snapshot.today).prefix(4)) { task in
                        Text(task.title).font(.footnote).lineLimit(1)
                    }
                    if count == 0 { Text("All clear. Enjoy your day.").font(.footnote).foregroundStyle(.secondary) }
                    Spacer(minLength: 0)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .widgetURL(open("today"))
            default:
                let large = family == .systemLarge
                VStack(alignment: .leading, spacing: large ? 8 : 7) {
                    HStack {
                        Link(destination: open("today")) { Header(title: "Today", count: count, accent: accent) }
                        Spacer()
                        Link(destination: open("ramble")) {
                            Image(systemName: "waveform").font(.system(size: 17, weight: .semibold)).foregroundStyle(accent)
                        }
                        Link(destination: open("add")) {
                            Image(systemName: "plus").font(.system(size: 14, weight: .bold)).foregroundStyle(.white)
                                .frame(width: 26, height: 26).background(Circle().fill(accent))
                        }
                        .padding(.leading, 10)
                    }
                    if count == 0 {
                        Spacer()
                        Text("All clear. Enjoy your day.").font(.subheadline).foregroundStyle(.secondary).frame(maxWidth: .infinity)
                        Spacer()
                    } else if large {
                        let overdue = Array(snapshot.overdue.prefix(5))
                        if !overdue.isEmpty {
                            Text("Overdue  \(snapshot.overdue.count)").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                            ForEach(overdue) { TaskRow(task: $0, overdue: true, compact: false) }
                        }
                        let today = Array(snapshot.today.prefix(9 - overdue.count))
                        if !today.isEmpty {
                            Text("Today  \(snapshot.today.count)").font(.caption.weight(.semibold)).foregroundStyle(.secondary).padding(.top, overdue.isEmpty ? 0 : 4)
                            ForEach(today) { TaskRow(task: $0, overdue: false, compact: false) }
                        }
                        Spacer(minLength: 0)
                    } else {
                        ForEach(snapshot.overdue.prefix(4)) { TaskRow(task: $0, overdue: true, compact: true) }
                        ForEach(snapshot.today.prefix(max(0, 4 - snapshot.overdue.count))) { TaskRow(task: $0, overdue: false, compact: true) }
                        Spacer(minLength: 0)
                    }
                }
            }
        }
    }
}

// MARK: - Add task & Ramble

struct AddTaskWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "add", provider: Provider()) { entry in
            let accent = entry.snapshot.accentColor
            VStack(alignment: .leading, spacing: 6) {
                Text("Add Task").font(.headline.weight(.bold)).foregroundStyle(accent)
                Label("Inbox", systemImage: "tray").font(.subheadline).foregroundStyle(.secondary)
                Spacer()
                HStack {
                    Spacer()
                    Image(systemName: "plus").font(.system(size: 20, weight: .bold)).foregroundStyle(.white)
                        .frame(width: 40, height: 40).background(Circle().fill(accent))
                }
            }
            .widgetURL(open("add"))
            .widgetCard()
        }
        .configurationDisplayName("Add Task")
        .description("Quickly add a task.")
        .supportedFamilies([.systemSmall])
    }
}

struct RambleWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "ramble", provider: Provider()) { entry in
            let accent = entry.snapshot.accentColor
            VStack(alignment: .leading, spacing: 4) {
                Text("Ramble").font(.headline.weight(.bold)).foregroundStyle(accent)
                Text("Speak. Get organized tasks.").font(.caption).foregroundStyle(.secondary)
                Spacer()
                HStack {
                    Spacer()
                    Image(systemName: "waveform").font(.system(size: 26, weight: .semibold)).foregroundStyle(accent)
                }
            }
            .widgetURL(open("ramble"))
            .widgetCard()
        }
        .configurationDisplayName("Ramble")
        .description("Speak. Get organized tasks.")
        .supportedFamilies([.systemSmall])
    }
}

// MARK: - Jump to

struct JumpWidget: Widget {
    private static let places: [(String, String, String)] = [
        ("Inbox", "tray", "inbox"), ("Today", "calendar", "today"), ("Upcoming", "calendar.day.timeline.left", "upcoming"), ("Browse", "square.grid.2x2", "browse"),
    ]
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "jump", provider: Provider()) { entry in
            let accent = entry.snapshot.accentColor
            HStack(spacing: 8) {
                ForEach(Self.places, id: \.2) { place in
                    Link(destination: open(place.2)) {
                        VStack(spacing: 6) {
                            Image(systemName: place.1).font(.system(size: 22, weight: .medium)).foregroundStyle(accent)
                            Text(place.0).font(.caption.weight(.semibold)).foregroundStyle(.primary)
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(accent.opacity(0.1)))
                    }
                }
            }
            .widgetCard()
        }
        .configurationDisplayName("Jump to")
        .description("Open Inbox, Today, Upcoming or Browse in one tap.")
        .supportedFamilies([.systemMedium])
    }
}

// MARK: - Projects

struct ProjectsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "projects", provider: Provider()) { entry in ProjectsView(entry: entry).widgetCard() }
            .configurationDisplayName("Projects")
            .description("Your projects and what's open in each.")
            .supportedFamilies([.systemMedium, .systemLarge])
    }
}

struct ProjectsView: View {
    let entry: Entry
    @Environment(\.widgetFamily) private var family
    var body: some View {
        let snapshot = entry.snapshot
        if entry.empty { SignedOut() } else {
            VStack(alignment: .leading, spacing: 9) {
                Link(destination: open("browse")) { Header(title: "Projects", count: snapshot.projects.count, accent: snapshot.accentColor) }
                ForEach(snapshot.projects.prefix(family == .systemLarge ? 10 : 4)) { project in
                    Link(destination: open("projects/\(project.id)")) {
                        HStack(spacing: 10) {
                            Image(systemName: "number").font(.system(size: 14, weight: .semibold)).foregroundStyle(Color(hex: project.color, fallback: .secondary))
                            Text(project.name).font(.subheadline).lineLimit(1)
                            Spacer()
                            Text("\(project.count)").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
                if snapshot.projects.isEmpty { Text("No projects yet.").font(.subheadline).foregroundStyle(.secondary) }
                Spacer(minLength: 0)
            }
        }
    }
}

// MARK: - Season

struct SeasonWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "season", provider: Provider()) { entry in SeasonView(entry: entry).widgetCard() }
            .configurationDisplayName("Season")
            .description("Your season and how its goals are going.")
            .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct SeasonView: View {
    let entry: Entry
    @Environment(\.widgetFamily) private var family
    var body: some View {
        let accent = entry.snapshot.accentColor
        if entry.empty { SignedOut() } else if let season = entry.snapshot.season {
            HStack(spacing: 16) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Season").font(.caption.weight(.semibold)).foregroundStyle(accent)
                    Text(season.name).font(.headline.weight(.bold)).lineLimit(2)
                    Spacer(minLength: 0)
                    ZStack {
                        Circle().stroke(accent.opacity(0.15), lineWidth: 6)
                        Circle().trim(from: 0, to: season.progress).stroke(accent, style: StrokeStyle(lineWidth: 6, lineCap: .round)).rotationEffect(.degrees(-90))
                        Text("\(season.daysLeft)").font(.system(size: 15, weight: .bold, design: .rounded))
                    }
                    .frame(width: 44, height: 44)
                    Text("days left").font(.caption2).foregroundStyle(.secondary)
                }
                if family == .systemMedium {
                    VStack(alignment: .leading, spacing: 10) {
                        ForEach(season.goals.prefix(3), id: \.self) { goal in
                            let color = Color(hex: goal.color, fallback: accent)
                            VStack(alignment: .leading, spacing: 4) {
                                Text(goal.title).font(.caption.weight(.medium)).lineLimit(1)
                                GeometryReader { size in
                                    Capsule().fill(color.opacity(0.15))
                                        .overlay(alignment: .leading) { Capsule().fill(color).frame(width: max(6, size.size.width * goal.progress)) }
                                }
                                .frame(height: 6)
                            }
                        }
                        Spacer(minLength: 0)
                    }
                }
            }
            .widgetURL(open("season"))
        } else {
            VStack(alignment: .leading, spacing: 4) {
                Text("Season").font(.headline.weight(.bold)).foregroundStyle(accent)
                Text("Start a season to see its progress here.").font(.caption).foregroundStyle(.secondary)
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .widgetURL(open("season"))
        }
    }
}
