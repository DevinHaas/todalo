# Todalo

A personal task manager with projects, labels, goals and rituals, used on several devices by one person.

## Devices and data

**Sync**:
Keeping one user's tasks, projects and labels the same on all of their devices.
_Avoid_: Replication, refresh

**Calendar sync**:
The two-way connection between Todalo and a user's Google Calendar.
_Avoid_: Sync (on its own), Google sync

**Recent window**:
The tasks every device keeps on hand: all open tasks plus tasks completed in the last 30 days.
_Avoid_: Cache, local data

**Older history**:
Completed tasks outside the recent window, loaded from the server only when a view asks for them.
_Avoid_: Archive (tasks are never archived)
