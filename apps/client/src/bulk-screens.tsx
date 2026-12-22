import { useEffect, useMemo, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { bulk, metadataReads } from "./runtime";
import { bulkMutations, completion, type ReorderInput, type ReorderPosition } from "./bulk";
import { SELECT_TASKS, SelectionToolbar, useSelection, type BulkActions, type Selection } from "./bulk-views";
import { nativeFeedback } from "./feedback";
import { isEditable, modalOpen } from "./keyboard";
import type { TaskDto } from "./tasks";
import type { SelectionSlots } from "./views";

export function useBulkWrites(userId: string) {
  const cache = useQueryClient();
  return useMemo(() => bulkMutations(bulk, cache, userId, nativeFeedback), [cache, userId]);
}

/**
 * Selection and bulk actions for a task collection screen. `tasks` are the
 * rows the screen shows (selected IDs that leave it drop out).
 */
export function useBulkSelection(userId: string, tasks: TaskDto[]): SelectionSlots {
  const selection = useSelection(tasks.map(task => task.id));
  useSelectionGestures(selection, tasks);
  const writes = useBulkWrites(userId);
  const complete = useMutation(writes.complete);
  const remove = useMutation(writes.remove);
  const clearDates = useMutation(writes.clearDates);
  const metadata = useMutation(writes.metadata);
  const move = useMutation(writes.move);
  // Picker data loads with the selection, not with every list.
  const labels = useQuery({ ...metadataReads.list(userId), enabled: selection.active });
  const actions: BulkActions = {
    complete: (selected) => complete.mutateAsync(completion(selected)),
    remove: (selected) => remove.mutateAsync({ tasks: selected }),
    clearDates: (selected) => clearDates.mutateAsync({ tasks: selected }),
    metadata: (selected, change) => metadata.mutateAsync({ tasks: selected, change }),
    move: (selected, destination) => move.mutateAsync({ tasks: selected, destination }),
    labels: labels.data?.labels,
  };
  return {
    toolbar: <SelectionToolbar selection={selection} tasks={tasks} actions={actions} />,
    row: (task) => selection.active ? { selected: selection.has(task.id), toggle: () => selection.toggle(task.id) } : undefined,
  };
}

/**
 * How selecting starts without a Select button: on touch, the ⋯ / Display menus' "Select tasks"
 * (SELECT_TASKS); with a keyboard, X (SELECT_TASKS too) and Escape to end it; with a mouse, a Shift-click on a row (adds the range from the last one)
 * or a ⌘/Ctrl-click (adds or removes one), as in Todoist.
 */
function useSelectionGestures(selection: Selection, tasks: TaskDto[]) {
  const latest = useRef({ selection, tasks });
  latest.current = { selection, tasks };
  useEffect(() => {
    const start = () => latest.current.selection.start();
    const row = (event: MouseEvent) => {
      if (event.button !== 0 || !(event.shiftKey || event.metaKey || event.ctrlKey)) return null;
      const target = event.target as Element;
      if (target.closest("input, textarea, [contenteditable], .dialog")) return null;
      const id = target.closest<HTMLElement>(".task-row[data-task-id]")?.dataset.taskId;
      return id && latest.current.tasks.some(task => task.id === id) ? id : null;
    };
    // Shift would also select the row's text: not on the way to a click that selects tasks.
    const down = (event: MouseEvent) => { if (row(event)) event.preventDefault(); };
    const click = (event: MouseEvent) => {
      const id = row(event);
      if (!id) return;
      event.preventDefault();
      event.stopPropagation();
      const { selection } = latest.current;
      selection.start();
      if (event.shiftKey) selection.extend(id); else selection.toggle(id);
    };
    const escape = (event: KeyboardEvent) => {
      // Escape first closes a dialog or field, or puts back a task being moved (keyboard-carry.ts).
      if (event.key !== "Escape" || event.defaultPrevented || !latest.current.selection.active || isEditable(event.target) || modalOpen() || document.querySelector("[data-moving]")) return;
      latest.current.selection.stop();
    };
    window.addEventListener("keydown", escape);
    window.addEventListener(SELECT_TASKS, start);
    document.addEventListener("mousedown", down, true);
    document.addEventListener("click", click, true);
    return () => { window.removeEventListener("keydown", escape); window.removeEventListener(SELECT_TASKS, start); document.removeEventListener("mousedown", down, true); document.removeEventListener("click", click, true); };
  }, []);
}

/** Manual reorder (drag or keyboard) of one task next to another in its project, or into a board column (`move`). */
export function useReorder(userId: string) {
  const reorder = useMutation(useBulkWrites(userId).reorder);
  return {
    reorder: (task: TaskDto, anchorId: string, position: ReorderPosition) => reorder.mutate({ task, anchorId, position }),
    move: (task: TaskDto, move: ReorderInput) => reorder.mutate({ task, ...move }),
  };
}
