"use client";

import React, { useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ExternalLink,
  FileText,
  Paperclip,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { TransactionAttachmentDTO } from "@/lib/types";
import { apiFetch, ApiError } from "@/lib/client-api";
import { useConfirm } from "@/components/ui/UiFeedbackProvider";

export function ReceiptAttachmentsModal({
  open,
  onOpenChange,
  planId,
  transactionId,
  transactionLabel,
  attachments,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  planId: string;
  transactionId: string;
  transactionLabel: string;
  attachments: TransactionAttachmentDTO[];
  onChanged: () => Promise<void>;
}) {
  const { confirm } = useConfirm();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleUpload = async (file: File) => {
    setUploading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(
        `/api/plans/${planId}/transactions/${transactionId}/attachments`,
        {
          method: "POST",
          body: formData,
        },
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? "Upload failed");
      }
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleDelete = async (attId: string) => {
    const ok = await confirm({
      title: "Delete Receipt Attachment?",
      description: "This receipt file will be permanently deleted.",
      confirmLabel: "Delete Receipt",
      tone: "danger",
    });
    if (!ok) return;
    setError(null);
    try {
      await apiFetch(`/api/plans/${planId}/attachments/${attId}`, {
        method: "DELETE",
      });
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Delete failed");
    }
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[85vh] w-[95vw] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Paperclip className="h-5 w-5 text-teal-600" />
              <div>
                <Dialog.Title className="text-base font-bold text-slate-900">
                  Receipts &amp; Attachments
                </Dialog.Title>
                <p className="text-xs text-slate-500">{transactionLabel}</p>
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

          <div className="mb-4">
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleUpload(file);
              }}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-xs font-semibold text-slate-700 transition hover:border-teal-500 hover:bg-teal-50/40 disabled:opacity-50"
            >
              <Upload className="h-4 w-4 text-teal-600" />
              {uploading
                ? "Uploading receipt..."
                : "Upload Receipt (JPG, PNG, WebP, GIF, PDF — max 10 MB)"}
            </button>
          </div>

          {attachments.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-400">
              No receipts attached to this transaction yet.
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {attachments.map((att) => {
                const isImage = att.mimeType.startsWith("image/");
                return (
                  <div
                    key={att.id}
                    className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50"
                  >
                    {isImage ? (
                      <a
                        href={att.url}
                        target="_blank"
                        rel="noreferrer"
                        className="block aspect-video overflow-hidden bg-slate-100"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={att.url}
                          alt={att.fileName}
                          className="h-full w-full object-cover transition hover:scale-105"
                        />
                      </a>
                    ) : (
                      <a
                        href={att.url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex aspect-video flex-col items-center justify-center gap-1 bg-slate-100 text-slate-500 hover:text-teal-700"
                      >
                        <FileText className="h-8 w-8" />
                        <span className="text-[11px] font-semibold">PDF</span>
                      </a>
                    )}
                    <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <div className="truncate font-medium text-slate-900">
                          {att.fileName}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {formatSize(att.sizeBytes)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <a
                          href={att.url}
                          target="_blank"
                          rel="noreferrer"
                          title="Open full size"
                          className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => handleDelete(att.id)}
                          title="Delete receipt"
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
