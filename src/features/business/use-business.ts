import { useCallback } from "react";
import { useAsyncData, type AsyncState } from "@/features/personal/use-async";
import { useBusiness } from "./context";

/**
 * Runs an API loader for the currently selected business workspace and
 * automatically reloads when the workspace changes. The loader receives the
 * verified workspace id and an AbortSignal.
 */
export function useBusinessData<T>(
  loader: (workspaceId: string, signal: AbortSignal) => Promise<T>,
  deps: unknown[] = [],
  options: { enabled?: boolean } = {}
): AsyncState<T> & { workspaceId: string | null } {
  const { activeWorkspaceId } = useBusiness();
  const enabled = options.enabled ?? true;
  const state = useAsyncData<T>(
    (signal) => {
      if (!enabled) return new Promise<T>(() => {});
      if (!activeWorkspaceId) return Promise.reject(new Error("No business workspace selected."));
      return loader(activeWorkspaceId, signal);
    },
    [activeWorkspaceId, enabled, ...deps]
  );
  const reload = state.reload;
  const reloadIfEnabled = useCallback(() => {
    if (enabled) reload();
  }, [enabled, reload]);
  if (!enabled) {
    return {
      data: null,
      error: null,
      loading: false,
      refreshing: false,
      reload: reloadIfEnabled,
      setData: state.setData,
      workspaceId: activeWorkspaceId,
    };
  }
  return { ...state, reload: reloadIfEnabled, workspaceId: activeWorkspaceId };
}
