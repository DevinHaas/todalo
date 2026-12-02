import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { metadataReads, tasks } from "./runtime";
import { taskUrl } from "./links";
import { operationId, taskMutations } from "./tasks";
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
  const { mutate: completeTask } = complete, { mutate: removeTask } = remove;
  const actions = useMemo<RowActions>(() => ({ complete: (task) => completeTask({ task, operationId: operationId() }), remove: (task) => removeTask(task) }), [completeTask, removeTask]);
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
