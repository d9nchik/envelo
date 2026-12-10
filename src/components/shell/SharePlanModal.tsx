"use client";

import React, { useCallback, useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Mail, Shield, Trash2, UserPlus, Users, X } from "lucide-react";
import type {
  PlanDTO,
  PlanInvitationDTO,
  PlanMemberDTO,
  PlanRole,
} from "@/lib/types";
import { apiFetch, ApiError } from "@/lib/client-api";
import { useConfirm } from "@/components/ui/UiFeedbackProvider";

export function SharePlanModal({
  open,
  onOpenChange,
  plan,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanDTO;
}) {
  const { confirm } = useConfirm();
  const [members, setMembers] = useState<PlanMemberDTO[]>([]);
  const [invitations, setInvitations] = useState<PlanInvitationDTO[]>([]);
  const [currentUserRole, setCurrentUserRole] = useState<PlanRole>("viewer");
  const [loading, setLoading] = useState(false);

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<PlanRole>("editor");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{
        members: PlanMemberDTO[];
        invitations: PlanInvitationDTO[];
        currentUserRole: PlanRole;
      }>(`/api/plans/${plan.id}/members`);
      setMembers(data.members);
      setInvitations(data.invitations);
      setCurrentUserRole(data.currentUserRole);
    } finally {
      setLoading(false);
    }
  }, [plan.id]);

  useEffect(() => {
    if (open) {
      setMessage(null);
      setError(null);
      void load();
    }
  }, [open, load]);

  const isOwner = currentUserRole === "owner";

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitting(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<{
        result: { status: "added" | "invited"; email: string };
        members: PlanMemberDTO[];
        invitations: PlanInvitationDTO[];
      }>(`/api/plans/${plan.id}/members`, {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), role }),
      });
      setMembers(res.members);
      setInvitations(res.invitations);
      setEmail("");
      setMessage(
        res.result.status === "added"
          ? `${res.result.email} was added to "${plan.name}".`
          : `Invitation created for ${res.result.email}. They will get access automatically when they sign up.`,
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to invite user");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRoleChange = async (userId: string, nextRole: PlanRole) => {
    setError(null);
    try {
      await apiFetch(`/api/plans/${plan.id}/members/${userId}`, {
        method: "PATCH",
        body: JSON.stringify({ role: nextRole }),
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update role");
    }
  };

  const handleRemoveMember = async (userId: string) => {
    const ok = await confirm({
      title: "Remove Member?",
      description: "Remove this member from the shared plan?",
      confirmLabel: "Remove Member",
      tone: "danger",
    });
    if (!ok) return;
    setError(null);
    try {
      await apiFetch(`/api/plans/${plan.id}/members/${userId}`, {
        method: "DELETE",
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to remove member");
    }
  };

  const handleRevokeInvite = async (invitationId: string) => {
    setError(null);
    try {
      await apiFetch(
        `/api/plans/${plan.id}/members/${invitationId}?type=invitation`,
        { method: "DELETE" },
      );
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to revoke invite");
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[85vh] w-[95vw] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-teal-600" />
              <div>
                <Dialog.Title className="text-base font-bold text-slate-900">
                  Share Plan
                </Dialog.Title>
                <p className="text-xs text-slate-500">
                  Collaborate on &ldquo;{plan.name}&rdquo; with household members
                </p>
              </div>
            </div>
            <Dialog.Close className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          {error && (
            <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}
          {message && (
            <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {message}
            </div>
          )}

          {isOwner && (
            <form
              onSubmit={handleInvite}
              className="mb-5 rounded-xl border border-slate-200 bg-slate-50 p-3.5"
            >
              <div className="mb-2 text-xs font-semibold text-slate-700">
                Add Member by Email
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="partner@example.com"
                  className="min-w-[180px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as PlanRole)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
                >
                  <option value="editor">Editor</option>
                  <option value="viewer">Viewer (Read-only)</option>
                  <option value="owner">Owner</option>
                </select>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  {submitting ? "Adding..." : "Invite"}
                </button>
              </div>
            </form>
          )}

          <div className="space-y-4">
            <div>
              <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Current Members ({members.length})
              </h4>
              {loading ? (
                <div className="py-4 text-center text-xs text-slate-400">
                  Loading members...
                </div>
              ) : (
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {members.map((m) => (
                    <div
                      key={m.userId}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                          <span className="truncate">{m.displayName}</span>
                          {m.isPlanOwner && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700">
                              <Shield className="h-2.5 w-2.5" /> Primary
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[11px] text-slate-500">
                          {m.email}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {isOwner && !m.isPlanOwner ? (
                          <>
                            <select
                              value={m.role}
                              onChange={(e) =>
                                handleRoleChange(
                                  m.userId,
                                  e.target.value as PlanRole,
                                )
                              }
                              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium"
                            >
                              <option value="editor">Editor</option>
                              <option value="viewer">Viewer</option>
                              <option value="owner">Owner</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => handleRemoveMember(m.userId)}
                              title="Remove member"
                              className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : (
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold capitalize text-slate-600">
                            {m.role}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {invitations.length > 0 && (
              <div>
                <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Pending Invitations ({invitations.length})
                </h4>
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {invitations.map((inv) => (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between gap-2 px-3.5 py-2 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Mail className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                        <span className="truncate font-medium text-slate-800">
                          {inv.email}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] capitalize text-slate-600">
                          {inv.role}
                        </span>
                      </div>
                      {isOwner && (
                        <button
                          type="button"
                          onClick={() => handleRevokeInvite(inv.id)}
                          className="text-[11px] font-semibold text-red-600 hover:underline"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
