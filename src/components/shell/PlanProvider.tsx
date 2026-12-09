"use client";

import React, { createContext, useCallback, useContext, useState } from "react";
import type { PlanDTO, SidebarAccountDTO } from "@/lib/types";
import type { AuthUser } from "@/lib/auth/session";
import { apiFetch } from "@/lib/client-api";
import { PlanSettingsModal } from "./PlanSettingsModal";
import { AddAccountModal } from "./AddAccountModal";
import { EditAccountModal } from "./EditAccountModal";

interface PlanContextValue {
  user: AuthUser;
  plan: PlanDTO;
  allPlans: PlanDTO[];
  accounts: SidebarAccountDTO[];
  dataVersion: number;
  bumpDataVersion: () => void;
  refreshAccounts: () => Promise<void>;
  refreshPlan: () => Promise<void>;
  openPlanSettings: () => void;
  openAddAccount: () => void;
  openEditAccount: (account: SidebarAccountDTO) => void;
}

const PlanContext = createContext<PlanContextValue | null>(null);

export function usePlan() {
  const ctx = useContext(PlanContext);
  if (!ctx) throw new Error("usePlan must be used within PlanProvider");
  return ctx;
}

export function PlanProvider({
  user,
  initialPlan,
  initialAllPlans,
  initialAccounts,
  children,
}: {
  user: AuthUser;
  initialPlan: PlanDTO;
  initialAllPlans: PlanDTO[];
  initialAccounts: SidebarAccountDTO[];
  children: React.ReactNode;
}) {
  const [plan, setPlan] = useState<PlanDTO>(initialPlan);
  const [allPlans, setAllPlans] = useState<PlanDTO[]>(initialAllPlans);
  const [accounts, setAccounts] = useState<SidebarAccountDTO[]>(initialAccounts);
  const [dataVersion, setDataVersion] = useState(0);

  const [planSettingsOpen, setPlanSettingsOpen] = useState(false);
  const [addAccountOpen, setAddAccountOpen] = useState(false);
  const [editingAccount, setEditingAccount] =
    useState<SidebarAccountDTO | null>(null);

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

  return (
    <PlanContext.Provider
      value={{
        user,
        plan,
        allPlans,
        accounts,
        dataVersion,
        bumpDataVersion,
        refreshAccounts,
        refreshPlan,
        openPlanSettings: () => setPlanSettingsOpen(true),
        openAddAccount: () => setAddAccountOpen(true),
        openEditAccount: (acc) => setEditingAccount(acc),
      }}
    >
      {children}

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

      <AddAccountModal
        open={addAccountOpen}
        onOpenChange={setAddAccountOpen}
        plan={plan}
        onCreated={async () => {
          await refreshAccounts();
          bumpDataVersion();
        }}
      />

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
    </PlanContext.Provider>
  );
}
