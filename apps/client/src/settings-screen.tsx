import { useMemo, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { metadata as metadataWrites, metadataReads, organizationReads, projectReads, projects as projectWrites, settings, settingsReads } from "./runtime";
import { projectMutations } from "./projects";
import { metadataMutations } from "./metadata";
import { settingsMutations } from "./settings";
import { ComposerChoices, SmartDates } from "./composer";
import { SmartDatesSetting } from "./settings-views";
import { inlineError } from "./toasts";

/** Provides the signed-in account's smart date setting to every composer. */
export function SmartDatesProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const query = useQuery(settingsReads.settings(userId));
  return <SmartDates.Provider value={query.data?.smartDateRecognition ?? false}>{children}</SmartDates.Provider>;
}

/** Provides the account's projects and labels to every composer's picker and Additional actions. */
export function ComposerChoicesProvider({ userId, owner, children }: { userId: string; owner?: { name: string; image: string | null }; children: ReactNode }) {
  const projects = useQuery(projectReads.list(userId));
  const metadata = useQuery(metadataReads.list(userId));
  // Every project's sections, for the title's `#project/section` menu (the Move dialog's read).
  const destinations = useQuery(organizationReads.destinations(userId));
  const cache = useQueryClient();
  const ownerName = owner?.name ?? "", ownerImage = owner?.image ?? null;
  const value = useMemo(() => ({
    projects: projects.data, labels: metadata.data?.labels, sections: destinations.data?.sections, owner: { name: ownerName, image: ownerImage },
    createLabel: (id: string, name: string) => metadataMutations(metadataWrites, cache, userId).createLabel(id, { name, color: null, favorite: false }),
    createProject: (name: string) => projectMutations(projectWrites, cache, userId).create({ name }),
  }), [projects.data, metadata.data, destinations.data, ownerName, ownerImage, cache, userId]);
  return <ComposerChoices.Provider value={value}>{children}</ComposerChoices.Provider>;
}

export function SmartDatesSettingScreen({ userId }: { userId: string }) {
  const cache = useQueryClient();
  const query = useQuery(settingsReads.settings(userId));
  const update = useMutation(useMemo(() => settingsMutations(settings, cache, userId).update, [cache, userId]));
  // A failed save rolls the switch back; flipping it again retries.
  return <SmartDatesSetting state={query} onRetry={() => void query.refetch()} pending={update.isPending}
    error={update.error && inlineError(update.error) ? `${update.error.message} The setting was not changed.` : null}
    onChange={(smartDateRecognition) => update.mutate({ ...query.data!, smartDateRecognition })} />;
}
