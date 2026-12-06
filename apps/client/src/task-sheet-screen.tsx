import { useMemo } from "react";
import { useEnergy } from "./energy-screens";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { attachmentReads, attachments as attachmentTransport, commentReads, comments as commentTransport, organizationReads } from "./runtime";
import { attachmentMutations } from "./attachments";
import { commentMutations } from "./comments";
import { operationId, type NewTask, type TaskDto } from "./tasks";
import { useTaskWrites } from "./task-writes";
import { useOrganizationMutations } from "./organization-screens";
import type { CommentSlots } from "./task-sheet";
import type { Account } from "./session";
import { useGoalSlots, useMilestoneSlots } from "./goal-screens";
import { inlineError, toasts } from "./toasts";
import { useBulkWrites } from "./bulk-screens";
import type { Horizon } from "../../../packages/server/src/task-dto";

/**
 * The task sheet's immediate writes for whichever screen opens it: completion
 * circles, delete, the project picker, the horizon (goals ticket 31), Add sub-task, the comments section and
 * goal links (goals ticket 02) and the milestone (ticket 06).
 * `onRemoved` runs once the delete is sent (the screen closes the sheet).
 */
export function useTaskSheet(account: Account, task: TaskDto | null | undefined, onRemoved: () => void) {
  const userId = account.user.id;
  const cache = useQueryClient();
  const writes = useTaskWrites(userId);
  const organize = useMutation(useOrganizationMutations(userId).organize);
  const metadata = useMutation(useBulkWrites(userId).metadata);
  const mutations = useMemo(() => commentMutations(commentTransport, cache, userId), [cache, userId]);
  const add = useMutation(mutations.add);
  const remove = useMutation(mutations.remove);
  const list = useQuery({ ...commentReads.task(userId, task?.id ?? ""), enabled: Boolean(task) });
  const files = useQuery({ ...attachmentReads.task(userId, task?.id ?? ""), enabled: Boolean(task) });
  const fileWrites = useMemo(() => attachmentMutations(attachmentTransport, cache, userId), [cache, userId]);
  const goals = useGoalSlots(userId, "tasks", task?.id);
  const milestone = useMilestoneSlots(userId, task?.id);
  const energy = useEnergy(userId, Boolean(task));
  // The phone's Move To… sheet lists sections too.
  const destinations = useQuery({ ...organizationReads.destinations(userId), enabled: Boolean(task) });
  if (!task) return {};
  const comments: CommentSlots = {
    state: list, onRetry: () => void list.refetch(),
    author: { name: account.user.name, image: account.user.image },
    add: (body) => add.mutateAsync({ taskId: task.id, body, id: operationId() }),
    remove: (comment) => remove.mutate({ taskId: task.id, id: comment.id }),
    error: inlineError(add.error ?? remove.error ?? undefined, ""),
    files: {
      state: files,
      attach: (picked) => fileWrites.attach(task.id, picked),
      remove: (attachment) => void fileWrites.remove(task.id, attachment.id).catch((error: Error) => toasts.add({ title: "Could not delete the file", description: error.message })),
      bytes: attachmentTransport.bytes,
      href: attachmentTransport.href,
      save: attachmentTransport.save && ((attachment) => void attachmentTransport.save!(attachment).then(
        saved => saved && toasts.add({ title: `Saved ${saved.name}`, description: saved.location }),
        (error: Error) => toasts.add({ title: "Could not save the file", description: error.message }))),
    },
  };
  return {
    onComplete: writes.actions.complete,
    onRemove: () => { writes.remove.mutate(task); onRemoved(); },
    onMove: (projectId: string | null, sectionId: string | null = null) => organize.mutateAsync({ task, change: { projectId, sectionId } }),
    moveTo: { sections: destinations.data?.sections ?? [], owner: { name: account.user.name, image: account.user.image } },
    // Goals ticket 31: failures toast (toasts.ts).
    onHorizon: (horizon: Horizon | null) => metadata.mutate({ tasks: [task], change: { horizon } }),
    onAddSubtask: (subtask: NewTask) => writes.create.mutateAsync(subtask),
    comments,
    goals,
    milestone,
    energy: energy.task(task),
  };
}
