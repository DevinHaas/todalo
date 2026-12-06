import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { metadataReads, tasks } from "./runtime";
import { taskUrl } from "./links";
import { operationId, taskKeys, taskMutations, type TaskDto, type TodayDto } from "./tasks";
import { datedDetails, detailsOf } from "./schedule";
import { toasts } from "./toasts";
import { nativeFeedback } from "./feedback";
import { markStep } from "./onboarding";
import type { RowActions } from "./views";
import { refreshProgress } from "./progress";

/** The signed-in user's task writes (taskMutations) for any screen. */
export function useTaskWrites(userId: string) {
  const cache = useQueryClient();
  // Onboarding's checklist ticks "Check off a task" and "Add a task" from here.
  const writes = useMemo(() => taskMutations(tasks, cache, userId, { play: (event) => { if (event === "taskCompleted") markStep("complete"); nativeFeedback.play(event); } }), [cache, userId]);
  const create = useMutation({ ...writes.create, mutationFn: async (task: Parameters<typeof writes.create.mutationFn>[0]) => { const saved = await writes.create.mutationFn(task); markStep("add"); return saved; } });
  // A completion can earn XP and badges: the progress chip and any unlock follow it.
  const complete = useMutation({ ...writes.complete, mutationFn: async (input: Parameters<typeof writes.complete.mutationFn>[0]) => { const result = await writes.complete.mutationFn(input); void refreshProgress(cache, userId); return result; } });
  const remove = useMutation(writes.remove);
  const update = useMutation(writes.update);
  // Stable (TanStack's mutate is), so memoised rows keep it between renders.
  const { mutateAsync: completeTask } = complete, { mutate: removeTask } = remove, { mutate: updateTask } = update;
  const actions = useMemo<RowActions>(() => {
    const current = (id: string) => cache.getQueryData<TodayDto>(taskKeys.today(userId))?.tasks.find(task => task.id === id);
    // Back to open on its current version: a one-off task's status, or the date a repeating
    // one had before completing moved it on to the next occurrence.
    const reopen = (before: TaskDto) => {
      // Outside Today's list (a project, a label, search) the row itself is the current version.
      const task = current(before.id) ?? before;
      if (task?.status === "done") updateTask({ id: task.id, details: { ...detailsOf(task), status: "todo" } });
      else if (task && task.dueDate !== before.dueDate) updateTask({ id: task.id, details: datedDetails(task, before) });
    };
    return {
      // A done row's checkbox reopens it. Completing shows a toast whose Undo reopens it once the
      // completion has saved (it then has the saved version to edit); a failed completion has its own toast.
      complete: (task) => {
        if (task.status === "done") return reopen(task);
        const completion = completeTask({ task, operationId: operationId() });
        const id = `completed-`;
        toasts.add({ id, title: "Task completed", description: task.title, actionProps: { children: "Undo", onClick: () => {
          toasts.close(id);
          completion.then(() => reopen(task), () => {});
        } } });
        completion.catch(() => toasts.close(id));
      },
      remove: (task) => removeTask(task),
    };
  }, [cache, userId, completeTask, removeTask, updateTask]);
  // Failures are toasted (toasts.ts); screens show no inline write banner.
  return { create, complete, remove, update, actions };
}

/**
 * The edit dialog's labels and "Task link · Copy link" (legacy TaskEditDialog
 * everywhere it opens). The link resolves before the tap: WebKit only allows
 * clipboard writes inside the gesture.
 */
export function useEditorExtras(userId: string, taskId: string | null) {
  const labels = useQuery({ ...metadataReads.list(userId), enabled: taskId !== null });
  const link = useQuery({ queryKey: ["user", userId, "task-link", taskId], queryFn: () => taskUrl(taskId!), enabled: taskId !== null, staleTime: Infinity, refetchInterval: false });
  return { labels: labels.data?.labels, shareUrl: link.data };
}
