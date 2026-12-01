// Called from Rust (widgets.rs) after a new snapshot is written: WidgetCenter is Swift-only.
import WidgetKit

@_cdecl("todalo_reload_widgets")
public func todaloReloadWidgets() {
    WidgetCenter.shared.reloadAllTimelines()
}
