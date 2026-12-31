// Business workspace context for the Phase 5 Business Desk.
// Loads the caller's authorised workspaces from /api/workspaces, keeps only
// business workspaces, and remembers the selected one. The selection is sent
// as `X-Workspace-Id` and is ALWAYS re-verified server-side (membership + type).

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  businessErrorMessage,
  BusinessApiError,
  listWorkspaces,
  type WorkspaceSummary,
} from "@/lib/business/api";

const STORAGE_KEY = "solvia_business_workspace_v1";
const LEGACY_STATE_KEY = "solvia_phase0_demo_state_v1";

interface BusinessContextValue {
  workspaces: WorkspaceSummary[];
  activeWorkspace: WorkspaceSummary | null;
  activeWorkspaceId: string | null;
  setActiveWorkspaceId: (id: string) => void;
  loading: boolean;
  error: string | null;
  errorStatus: number | null;
  reload: () => Promise<void>;
}

const BusinessContext = createContext<BusinessContextValue | null>(null);

function readStoredSelection(): string | null {
  try {
    const direct = localStorage.getItem(STORAGE_KEY);
    if (direct) return direct;
  } catch {
    /* ignore */
  }
  return null;
}

function readLegacyActiveWorkspace(): string | null {
  try {
    const raw = localStorage.getItem(LEGACY_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { activeWorkspaceId?: string };
    return parsed?.activeWorkspaceId ?? null;
  } catch {
    return null;
  }
}

export function BusinessProvider({ children }: { children: React.ReactNode }) {
  const [allWorkspaces, setAllWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(() => readStoredSelection());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    setErrorStatus(null);
    try {
      const list = await listWorkspaces();
      setAllWorkspaces(list);
    } catch (err) {
      setError(businessErrorMessage(err));
      setErrorStatus(err instanceof BusinessApiError ? err.status : null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await listWorkspaces();
        if (!cancelled) setAllWorkspaces(list);
      } catch (err) {
        if (!cancelled) {
          setError(businessErrorMessage(err));
          setErrorStatus(err instanceof BusinessApiError ? err.status : null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const workspaces = useMemo(
    () => allWorkspaces.filter((w) => w.type === "business"),
    [allWorkspaces]
  );

  const activeWorkspace = useMemo(() => {
    if (workspaces.length === 0) return null;
    const bySelected = workspaces.find((w) => w.id === selectedId);
    if (bySelected) return bySelected;
    const legacy = readLegacyActiveWorkspace();
    const byLegacy = legacy ? workspaces.find((w) => w.id === legacy) : null;
    return byLegacy ?? workspaces[0];
  }, [workspaces, selectedId]);

  const setActiveWorkspaceId = useCallback((id: string) => {
    setSelectedId(id);
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      /* ignore */
    }
  }, []);

  const value = useMemo<BusinessContextValue>(
    () => ({
      workspaces,
      activeWorkspace,
      activeWorkspaceId: activeWorkspace?.id ?? null,
      setActiveWorkspaceId,
      loading,
      error,
      errorStatus,
      reload,
    }),
    [workspaces, activeWorkspace, setActiveWorkspaceId, loading, error, errorStatus, reload]
  );

  return <BusinessContext.Provider value={value}>{children}</BusinessContext.Provider>;
}

export function useBusiness(): BusinessContextValue {
  const ctx = useContext(BusinessContext);
  if (!ctx) throw new Error("useBusiness must be used inside BusinessProvider");
  return ctx;
}
