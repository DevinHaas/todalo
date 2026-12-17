import { useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { attachments } from "./runtime";
import { attachmentMutations } from "./attachments";
import { ProjectFiles } from "./attachment-views";

export function ProjectFilesScreen({ userId, projectId }: { userId: string; projectId: string }) {
  const cache = useQueryClient();
  const writes = useMemo(() => attachmentMutations(attachments, cache, userId), [cache, userId]);
  return <ProjectFiles upload={files => writes.upload(projectId, files)} />;
}
