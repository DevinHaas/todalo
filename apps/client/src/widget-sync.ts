// Keeps the Home Screen widgets' snapshot (widgets.ts) current from the app's own queries.
import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { personalizationReads, projectReads, reads, seasonReads } from "./runtime";
import { widgetSnapshot } from "./widgets";

const supported = isTauri() && /iPhone|iPad|iPod/.test(navigator.userAgent);

/** In the shell (iOS app only): keeps the widgets' snapshot current, a beat after the data settles. */
export function useWidgetSync(userId: string) {
  const enabled = supported && Boolean(userId);
  const tasks = useQuery({ ...reads.today(userId), enabled });
  const projects = useQuery({ ...projectReads.list(userId), enabled });
  const season = useQuery({ ...seasonReads.current(userId), enabled });
  const design = useQuery({ ...personalizationReads.document(userId), enabled });
  const snapshot = useMemo(() => tasks.data && projects.data ? widgetSnapshot({
    tasks: tasks.data.tasks, projects: projects.data, season: season.data?.season ?? null, accent: design.data?.design.accent ?? null,
  }) : null, [tasks.data, projects.data, season.data, design.data]);
  const key = snapshot ? JSON.stringify(snapshot) : null;
  useEffect(() => {
    if (!enabled || !key) return;
    const timer = setTimeout(() => void invoke("update_widgets", { snapshot: JSON.parse(key) }).catch(() => undefined), 800);
    return () => clearTimeout(timer);
  }, [enabled, key]);
}
