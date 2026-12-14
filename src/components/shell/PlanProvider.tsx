"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import dynamic from "next/dynamic";
import { HelpCircle } from "lucide-react";
import {
  DEFAULT_FLAG_LABELS,
  type FlagColor,
  type PlanDTO,
  type SidebarAccountDTO,
} from "@/lib/types";
import type { AuthUser } from "@/lib/auth/session";
import { apiFetch } from "@/lib/client-api";
import type { ThemeChoice } from "./DisplayOptionsModal";
import { OfflineSyncProvider } from "./OfflineSyncProvider";
import { PerfProfiler } from "@/lib/perf/PerfProfiler";

const PlanSettingsModal = dynamic(
  () => import("./PlanSettingsModal").then((m) => m.PlanSettingsModal),
  { ssr: false },
);
const AddAccountModal = dynamic(
  () => import("./AddAccountModal").then((m) => m.AddAccountModal),
  { ssr: false },
);
const EditAccountModal = dynamic(
  () => import("./EditAccountModal").then((m) => m.EditAccountModal),
  { ssr: false },
);
const DisplayOptionsModal = dynamic(
  () => import("./DisplayOptionsModal").then((m) => m.DisplayOptionsModal),
  { ssr: false },
);
const EditFlagsModal = dynamic(
  () => import("./EditFlagsModal").then((m) => m.EditFlagsModal),
  { ssr: false },
);
const ManagePayeesModal = dynamic(
  () => import("./ManagePayeesModal").then((m) => m.ManagePayeesModal),
  { ssr: false },
);
const FreshStartModal = dynamic(
  () => import("./FreshStartModal").then((m) => m.FreshStartModal),
  { ssr: false },
);
const KeyboardShortcutsModal = dynamic(
  () =>
    import("./KeyboardShortcutsModal").then((m) => m.KeyboardShortcutsModal),
  { ssr: false },
);
const SharePlanModal = dynamic(
  () => import("./SharePlanModal").then((m) => m.SharePlanModal),
  { ssr: false },
);
const QuickAddTransactionModal = dynamic(
  () =>
    import("./QuickAddTransactionModal").then(
      (m) => m.QuickAddTransactionModal,
    ),
  { ssr: false },
);

export interface UndoCommand {
  label: string;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

interface PlanContextValue {
  user: AuthUser;
  plan: PlanDTO;
  allPlans: PlanDTO[];
  accounts: SidebarAccountDTO[];
  flagLabels: Record<FlagColor, string>;
  dataVersion: number;
  // Display & Privacy
  theme: ThemeChoice;
  progressBarsOn: boolean;
  setProgressBarsOn: (v: boolean) => void;
  differentiateWithoutColor: boolean;
  showDaysOfBuffering: boolean;
  hideAmounts: boolean;
  toggleHideAmounts: () => void;
  // Global Undo / Redo (FR-015)
  canUndo: boolean;
  canRedo: boolean;
  undoBusy: boolean;
  pushCommand: (cmd: UndoCommand) => void;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  // Data refreshers
  bumpDataVersion: () => void;
  setAccounts: React.Dispatch<React.SetStateAction<SidebarAccountDTO[]>>;
  refreshAccounts: () => Promise<void>;
  refreshPlan: () => Promise<void>;
  // Modals
  openPlanSettings: () => void;
  openAddAccount: () => void;
  openEditAccount: (account: SidebarAccountDTO) => void;
  openManagePayees: () => void;
  openEditFlags: () => void;
  openDisplayOptions: () => void;
  openFreshStart: () => void;
  openShortcuts: () => void;
  openSharePlan: () => void;
  openQuickAdd: () => void;
  mobileDrawerOpen: boolean;
  setMobileDrawerOpen: (v: boolean) => void;
  planSwitcherOpen: boolean;
  setPlanSwitcherOpen: (v: boolean) => void;
  mobileNavHidden: boolean;
  setMobileNavHidden: (v: boolean) => void;
}

const PlanContext = createContext<PlanContextValue | null>(null);

export function usePlan() {
  const ctx = useContext(PlanContext);
  if (!ctx) throw new Error("usePlan must be used within PlanProvider");
  return ctx;
}

const LS_KEY = "envelo_display_prefs_v1";

export function PlanProvider({
  user,
  initialPlan,
  initialAllPlans,
  initialAccounts,
  initialFlagLabels,
  children,
}: {
  user: AuthUser;
  initialPlan: PlanDTO;
  initialAllPlans: PlanDTO[];
  initialAccounts: SidebarAccountDTO[];
  initialFlagLabels?: Record<FlagColor, string>;
  children: React.ReactNode;
}) {
  const [plan, setPlan] = useState<PlanDTO>(initialPlan);
  const [allPlans, setAllPlans] = useState<PlanDTO[]>(initialAllPlans);
  const [accounts, setAccounts] = useState<SidebarAccountDTO[]>(initialAccounts);
  const [flagLabels, setFlagLabels] = useState<Record<FlagColor, string>>(
    initialFlagLabels ?? DEFAULT_FLAG_LABELS,
  );
  const [dataVersion, setDataVersion] = useState(0);

  // Display preferences (persisted in localStorage)
  const [theme, setTheme] = useState<ThemeChoice>("light");
  const [progressBarsOn, setProgressBarsOnState] = useState(true);
  const [differentiateWithoutColor, setDifferentiateWithoutColor] =
    useState(false);
  const [showDaysOfBuffering, setShowDaysOfBuffering] = useState(false);
  const [hideAmounts, setHideAmounts] = useState(false);

  // Modals
  const [planSettingsOpen, setPlanSettingsOpen] = useState(false);
  const [addAccountOpen, setAddAccountOpen] = useState(false);
  const [editingAccount, setEditingAccount] =
    useState<SidebarAccountDTO | null>(null);
  const [managePayeesOpen, setManagePayeesOpen] = useState(false);
  const [editFlagsOpen, setEditFlagsOpen] = useState(false);
  const [displayOptionsOpen, setDisplayOptionsOpen] = useState(false);
  const [freshStartOpen, setFreshStartOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [sharePlanOpen, setSharePlanOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [planSwitcherOpen, setPlanSwitcherOpen] = useState(false);
  const [mobileNavHidden, setMobileNavHidden] = useState(false);

  // Undo / Redo Stacks (FR-015, NFR-007)
  const undoStackRef = useRef<UndoCommand[]>([]);
  const redoStackRef = useRef<UndoCommand[]>([]);
  const [stackCounts, setStackCounts] = useState({ undo: 0, redo: 0 });
  const [undoBusy, setUndoBusy] = useState(false);

  // Hydrate display preferences
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<{
          theme: ThemeChoice;
          progressBarsOn: boolean;
          differentiateWithoutColor: boolean;
          showDaysOfBuffering: boolean;
          hideAmounts: boolean;
        }>;
        if (parsed.theme) setTheme(parsed.theme);
        if (typeof parsed.progressBarsOn === "boolean")
          setProgressBarsOnState(parsed.progressBarsOn);
        if (typeof parsed.differentiateWithoutColor === "boolean")
          setDifferentiateWithoutColor(parsed.differentiateWithoutColor);
        if (typeof parsed.showDaysOfBuffering === "boolean")
          setShowDaysOfBuffering(parsed.showDaysOfBuffering);
        if (typeof parsed.hideAmounts === "boolean")
          setHideAmounts(parsed.hideAmounts);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Persist & apply theme to <html>
  useEffect(() => {
    try {
      window.localStorage.setItem(
        LS_KEY,
        JSON.stringify({
          theme,
          progressBarsOn,
          differentiateWithoutColor,
          showDaysOfBuffering,
          hideAmounts,
        }),
      );
    } catch {
      // Ignore
    }

    const applyDarkClass = () => {
      const wantsDark =
        theme === "dark" ||
        (theme === "system" &&
          window.matchMedia("(prefers-color-scheme: dark)").matches);
      document.documentElement.classList.toggle("dark", wantsDark);
    };
    applyDarkClass();

    if (theme === "system") {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      mq.addEventListener("change", applyDarkClass);
      return () => mq.removeEventListener("change", applyDarkClass);
    }
  }, [theme, progressBarsOn, differentiateWithoutColor, showDaysOfBuffering, hideAmounts]);

  const bumpDataVersion = useCallback(() => {
    setDataVersion((v) => v + 1);
  }, []);

  const refreshAccounts = useCallback(async () => {
    const res = await apiFetch<{ accounts: SidebarAccountDTO[] }>(
      `/api/plans/${plan.id}/accounts`,
    );
    setAccounts(res.accounts);
  }, [plan.id]);

  const refreshPlan = useCallback(async () => {
    const [pRes, listRes] = await Promise.all([
      apiFetch<{ plan: PlanDTO }>(`/api/plans/${plan.id}`),
      apiFetch<{ plans: PlanDTO[] }>("/api/plans"),
    ]);
    setPlan(pRes.plan);
    setAllPlans(listRes.plans);
  }, [plan.id]);

  const pushCommand = useCallback((cmd: UndoCommand) => {
    undoStackRef.current = [...undoStackRef.current.slice(-49), cmd];
    redoStackRef.current = [];
    setStackCounts({ undo: undoStackRef.current.length, redo: 0 });
  }, []);

  const undo = useCallback(async () => {
    if (undoBusy || undoStackRef.current.length === 0) return;
    const cmd = undoStackRef.current[undoStackRef.current.length - 1]!;
    undoStackRef.current = undoStackRef.current.slice(0, -1);
    setUndoBusy(true);
    try {
      await cmd.undo();
      redoStackRef.current = [...redoStackRef.current, cmd];
      await refreshAccounts();
      bumpDataVersion();
    } finally {
      setStackCounts({
        undo: undoStackRef.current.length,
        redo: redoStackRef.current.length,
      });
      setUndoBusy(false);
    }
  }, [undoBusy, refreshAccounts, bumpDataVersion]);

  const redo = useCallback(async () => {
    if (undoBusy || redoStackRef.current.length === 0) return;
    const cmd = redoStackRef.current[redoStackRef.current.length - 1]!;
    redoStackRef.current = redoStackRef.current.slice(0, -1);
    setUndoBusy(true);
    try {
      await cmd.redo();
      undoStackRef.current = [...undoStackRef.current, cmd];
      await refreshAccounts();
      bumpDataVersion();
    } finally {
      setStackCounts({
        undo: undoStackRef.current.length,
        redo: redoStackRef.current.length,
      });
      setUndoBusy(false);
    }
  }, [undoBusy, refreshAccounts, bumpDataVersion]);

  // Global keyboard shortcuts: ? (Help), Cmd/Ctrl+Z (Undo), Cmd/Ctrl+Shift+Z (Redo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (
        !managePayeesOpen &&
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "z" &&
        !inInput
      ) {
        e.preventDefault();
        if (e.shiftKey) {
          void redo();
        } else {
          void undo();
        }
        return;
      }

      if (!inInput && e.key === "?") {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo, redo, managePayeesOpen]);

  const toggleHideAmounts = useCallback(
    () => setHideAmounts((v) => !v),
    [],
  );
  const openPlanSettings = useCallback(() => setPlanSettingsOpen(true), []);
  const openAddAccount = useCallback(() => setAddAccountOpen(true), []);
  const openEditAccount = useCallback(
    (acc: SidebarAccountDTO) => setEditingAccount(acc),
    [],
  );
  const openManagePayees = useCallback(() => setManagePayeesOpen(true), []);
  const openEditFlags = useCallback(() => setEditFlagsOpen(true), []);
  const openDisplayOptions = useCallback(() => setDisplayOptionsOpen(true), []);
  const openFreshStart = useCallback(() => setFreshStartOpen(true), []);
  const openShortcuts = useCallback(() => setShortcutsOpen(true), []);
  const openSharePlan = useCallback(() => setSharePlanOpen(true), []);
  const openQuickAdd = useCallback(() => setQuickAddOpen(true), []);

  const contextValue = useMemo<PlanContextValue>(
    () => ({
      user,
      plan,
      allPlans,
      accounts,
      flagLabels,
      dataVersion,
      theme,
      progressBarsOn,
      setProgressBarsOn: setProgressBarsOnState,
      differentiateWithoutColor,
      showDaysOfBuffering,
      hideAmounts,
      toggleHideAmounts,
      canUndo: stackCounts.undo > 0,
      canRedo: stackCounts.redo > 0,
      undoBusy,
      pushCommand,
      undo,
      redo,
      bumpDataVersion,
      setAccounts,
      refreshAccounts,
      refreshPlan,
      openPlanSettings,
      openAddAccount,
      openEditAccount,
      openManagePayees,
      openEditFlags,
      openDisplayOptions,
      openFreshStart,
      openShortcuts,
      openSharePlan,
      openQuickAdd,
      mobileDrawerOpen,
      setMobileDrawerOpen,
      planSwitcherOpen,
      setPlanSwitcherOpen,
      mobileNavHidden,
      setMobileNavHidden,
    }),
    [
      user,
      plan,
      allPlans,
      accounts,
      flagLabels,
      dataVersion,
      theme,
      progressBarsOn,
      differentiateWithoutColor,
      showDaysOfBuffering,
      hideAmounts,
      toggleHideAmounts,
      stackCounts.undo,
      stackCounts.redo,
      undoBusy,
      pushCommand,
      undo,
      redo,
      bumpDataVersion,
      refreshAccounts,
      refreshPlan,
      openPlanSettings,
      openAddAccount,
      openEditAccount,
      openManagePayees,
      openEditFlags,
      openDisplayOptions,
      openFreshStart,
      openShortcuts,
      openSharePlan,
      openQuickAdd,
      mobileDrawerOpen,
      planSwitcherOpen,
      mobileNavHidden,
    ],
  );

  return (
    <PerfProfiler id="PlanProvider">
      <PlanContext.Provider value={contextValue}>
        <OfflineSyncProvider
          user={user}
          plan={plan}
          accounts={accounts}
          flagLabels={flagLabels}
          dataVersion={dataVersion}
          refreshAccounts={refreshAccounts}
          bumpDataVersion={bumpDataVersion}
        >
          <div className={hideAmounts ? "envelo-hide-amounts contents" : "contents"}>
            {children}
          </div>

          {/* Floating Help Button (?) per docs/03 §1.1 (desktop xl+ only so it never blocks touch nav) */}
          <button
            type="button"
            onClick={openShortcuts}
            title="Keyboard Shortcuts (?)"
            aria-label="Keyboard Shortcuts"
            className="fixed right-4 bottom-4 z-40 hidden h-9 w-9 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-600 shadow-lg transition hover:border-teal-600 hover:text-teal-700 xl:flex"
          >
            <HelpCircle className="h-4 w-4" />
          </button>

          {planSettingsOpen && (
            <PlanSettingsModal
              open={planSettingsOpen}
              onOpenChange={setPlanSettingsOpen}
              plan={plan}
              onSaved={(updated) => {
                setPlan(updated);
                setAllPlans((prev) =>
                  prev.map((p) => (p.id === updated.id ? updated : p)),
                );
                bumpDataVersion();
              }}
            />
          )}

          {addAccountOpen && (
            <AddAccountModal
              open={addAccountOpen}
              onOpenChange={setAddAccountOpen}
              plan={plan}
              onCreated={async () => {
                await refreshAccounts();
                bumpDataVersion();
              }}
            />
          )}

          {editingAccount && (
            <EditAccountModal
              open={Boolean(editingAccount)}
              onOpenChange={(open) => {
                if (!open) setEditingAccount(null);
              }}
              plan={plan}
              account={editingAccount}
              onSaved={async () => {
                await refreshAccounts();
                bumpDataVersion();
              }}
            />
          )}

          {displayOptionsOpen && (
            <DisplayOptionsModal
              open={displayOptionsOpen}
              onOpenChange={setDisplayOptionsOpen}
              theme={theme}
              progressBarsOn={progressBarsOn}
              differentiateWithoutColor={differentiateWithoutColor}
              showDaysOfBuffering={showDaysOfBuffering}
              onApply={(next) => {
                setTheme(next.theme);
                setProgressBarsOnState(next.progressBarsOn);
                setDifferentiateWithoutColor(next.differentiateWithoutColor);
                setShowDaysOfBuffering(next.showDaysOfBuffering);
              }}
            />
          )}

          {editFlagsOpen && (
            <EditFlagsModal
              open={editFlagsOpen}
              onOpenChange={setEditFlagsOpen}
              plan={plan}
              flagLabels={flagLabels}
              onSaved={setFlagLabels}
            />
          )}

          {managePayeesOpen && (
            <ManagePayeesModal
              open={managePayeesOpen}
              onOpenChange={setManagePayeesOpen}
              plan={plan}
              onChanged={bumpDataVersion}
            />
          )}

          {freshStartOpen && (
            <FreshStartModal
              open={freshStartOpen}
              onOpenChange={setFreshStartOpen}
              plan={plan}
            />
          )}

          {shortcutsOpen && (
            <KeyboardShortcutsModal
              open={shortcutsOpen}
              onOpenChange={setShortcutsOpen}
            />
          )}

          {sharePlanOpen && (
            <SharePlanModal
              open={sharePlanOpen}
              onOpenChange={setSharePlanOpen}
              plan={plan}
            />
          )}

          {quickAddOpen && (
            <QuickAddTransactionModal
              open={quickAddOpen}
              onOpenChange={setQuickAddOpen}
              plan={plan}
              accounts={accounts}
              onCreated={async (createdTxId, payload) => {
                let currentId = createdTxId;
                pushCommand({
                  label: "Quick Add transaction",
                  undo: async () => {
                    await apiFetch(
                      `/api/plans/${plan.id}/transactions/${currentId}?confirmReconciledEdit=true`,
                      { method: "DELETE" },
                    );
                  },
                  redo: async () => {
                    const recreated = await apiFetch<{ id: string }>(
                      `/api/plans/${plan.id}/transactions`,
                      {
                        method: "POST",
                        body: JSON.stringify(payload),
                      },
                    );
                    currentId = recreated.id;
                  },
                });
                await refreshAccounts();
                bumpDataVersion();
              }}
            />
          )}
        </OfflineSyncProvider>
      </PlanContext.Provider>
    </PerfProfiler>
  );
}
