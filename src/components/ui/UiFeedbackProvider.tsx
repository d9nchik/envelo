"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Undo2,
  X,
  XCircle,
} from "lucide-react";

export interface ConfirmOptions {
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "default" | "danger";
  secondaryAction?: {
    label: string;
    tone?: "default" | "danger";
  };
}

export type ConfirmResult = "confirm" | "secondary" | "cancel";

export interface PromptOptions {
  title: string;
  description?: React.ReactNode;
  defaultValue?: string;
  placeholder?: string;
  inputType?: "text" | "password";
  confirmLabel?: string;
  cancelLabel?: string;
  validate?: (value: string) => string | null;
}

export interface ToastOptions {
  title: string;
  description?: string;
  tone?: "info" | "success" | "warning" | "error";
  durationMs?: number;
  actionLabel?: string;
  onAction?: () => void | Promise<void>;
  onUndo?: () => void | Promise<void>;
}

interface ToastItem extends ToastOptions {
  id: string;
}

interface UiFeedbackContextValue {
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  confirmChoice: (opts: ConfirmOptions) => Promise<ConfirmResult>;
  prompt: (opts: PromptOptions) => Promise<string | null>;
  toast: (opts: ToastOptions) => string;
  dismissToast: (id: string) => void;
}

const UiFeedbackContext = createContext<UiFeedbackContextValue | null>(null);

export function useUiFeedback() {
  const ctx = useContext(UiFeedbackContext);
  if (!ctx) {
    throw new Error("useUiFeedback must be used within UiFeedbackProvider");
  }
  return ctx;
}

export function useConfirm() {
  const { confirm, confirmChoice } = useUiFeedback();
  return { confirm, confirmChoice };
}

export function usePrompt() {
  return useUiFeedback().prompt;
}

export function useToast() {
  const { toast, dismissToast } = useUiFeedback();
  return { toast, dismissToast };
}

export function UiFeedbackProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [confirmState, setConfirmState] = useState<{
    opts: ConfirmOptions;
    resolve: (res: ConfirmResult) => void;
  } | null>(null);

  const [promptState, setPromptState] = useState<{
    opts: PromptOptions;
    resolve: (res: string | null) => void;
  } | null>(null);
  const [promptValue, setPromptValue] = useState("");
  const [promptError, setPromptError] = useState<string | null>(null);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const toastSeqRef = useRef(0);

  const dismissToast = useCallback((id: string) => {
    const t = timersRef.current.get(id);
    if (t) {
      clearTimeout(t);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (opts: ToastOptions): string => {
      const id = `toast-${Date.now()}-${++toastSeqRef.current}`;
      const duration = opts.durationMs ?? (opts.onUndo || opts.onAction ? 6500 : 4000);
      setToasts((prev) => [...prev.slice(-4), { ...opts, id }]);
      if (duration > 0) {
        const timer = setTimeout(() => {
          dismissToast(id);
        }, duration);
        timersRef.current.set(id, timer);
      }
      return id;
    },
    [dismissToast],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const confirmChoice = useCallback(
    (opts: ConfirmOptions): Promise<ConfirmResult> => {
      return new Promise<ConfirmResult>((resolve) => {
        setConfirmState({ opts, resolve });
      });
    },
    [],
  );

  const confirm = useCallback(
    async (opts: ConfirmOptions): Promise<boolean> => {
      const res = await confirmChoice(opts);
      return res === "confirm";
    },
    [confirmChoice],
  );

  const prompt = useCallback((opts: PromptOptions): Promise<string | null> => {
    return new Promise<string | null>((resolve) => {
      setPromptValue(opts.defaultValue ?? "");
      setPromptError(null);
      setPromptState({ opts, resolve });
    });
  }, []);

  const resolveConfirm = (res: ConfirmResult) => {
    if (!confirmState) return;
    const fn = confirmState.resolve;
    setConfirmState(null);
    fn(res);
  };

  const resolvePrompt = (val: string | null) => {
    if (!promptState) return;
    const fn = promptState.resolve;
    setPromptState(null);
    setPromptError(null);
    fn(val);
  };

  const handlePromptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptState) return;
    if (promptState.opts.validate) {
      const err = promptState.opts.validate(promptValue);
      if (err) {
        setPromptError(err);
        return;
      }
    }
    resolvePrompt(promptValue);
  };

  return (
    <UiFeedbackContext.Provider
      value={{ confirm, confirmChoice, prompt, toast, dismissToast }}
    >
      {children}

      {/* Confirm Dialog */}
      <Dialog.Root
        open={Boolean(confirmState)}
        onOpenChange={(open) => {
          if (!open) resolveConfirm("cancel");
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[70] bg-slate-950/50 backdrop-blur-[1px]" />
          <Dialog.Content className="fixed top-1/2 left-1/2 z-[71] w-[92vw] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                {confirmState?.opts.tone === "danger" && (
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
                )}
                <Dialog.Title className="text-base font-semibold text-slate-900">
                  {confirmState?.opts.title}
                </Dialog.Title>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => resolveConfirm("cancel")}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {confirmState?.opts.description && (
              <div className="mb-5 text-sm leading-relaxed text-slate-600">
                {confirmState.opts.description}
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => resolveConfirm("cancel")}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {confirmState?.opts.cancelLabel ?? "Cancel"}
              </button>
              {confirmState?.opts.secondaryAction && (
                <button
                  type="button"
                  onClick={() => resolveConfirm("secondary")}
                  className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                    confirmState.opts.secondaryAction.tone === "danger"
                      ? "border border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100"
                      : "border border-teal-600 bg-white text-teal-700 hover:bg-teal-50"
                  }`}
                >
                  {confirmState.opts.secondaryAction.label}
                </button>
              )}
              <button
                type="button"
                autoFocus
                onClick={() => resolveConfirm("confirm")}
                className={`rounded-lg px-4 py-2 text-xs font-semibold text-white transition ${
                  confirmState?.opts.tone === "danger"
                    ? "bg-rose-600 hover:bg-rose-700"
                    : "bg-teal-600 hover:bg-teal-700"
                }`}
              >
                {confirmState?.opts.confirmLabel ?? "Confirm"}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Prompt Dialog */}
      <Dialog.Root
        open={Boolean(promptState)}
        onOpenChange={(open) => {
          if (!open) resolvePrompt(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[70] bg-slate-950/50 backdrop-blur-[1px]" />
          <Dialog.Content className="fixed top-1/2 left-1/2 z-[71] w-[92vw] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <Dialog.Title className="text-base font-semibold text-slate-900">
                {promptState?.opts.title}
              </Dialog.Title>
              <button
                type="button"
                aria-label="Close"
                onClick={() => resolvePrompt(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {promptState?.opts.description && (
              <div className="mb-3 text-xs leading-relaxed text-slate-600">
                {promptState.opts.description}
              </div>
            )}

            <form onSubmit={handlePromptSubmit} className="space-y-4">
              <div>
                <input
                  type={promptState?.opts.inputType ?? "text"}
                  autoFocus
                  value={promptValue}
                  onChange={(e) => {
                    setPromptValue(e.target.value);
                    if (promptError) setPromptError(null);
                  }}
                  placeholder={promptState?.opts.placeholder}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
                {promptError && (
                  <p className="mt-1 text-xs text-rose-600">{promptError}</p>
                )}
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => resolvePrompt(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {promptState?.opts.cancelLabel ?? "Cancel"}
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                >
                  {promptState?.opts.confirmLabel ?? "Save"}
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Non-Blocking Toast Stack */}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed right-4 bottom-16 z-[65] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2 md:bottom-4"
      >
        {toasts.map((t) => {
          const tone = t.tone ?? "info";
          const Icon =
            tone === "success"
              ? CheckCircle2
              : tone === "warning"
                ? AlertTriangle
                : tone === "error"
                  ? XCircle
                  : Info;
          const iconColor =
            tone === "success"
              ? "text-emerald-600"
              : tone === "warning"
                ? "text-amber-600"
                : tone === "error"
                  ? "text-rose-600"
                  : "text-teal-600";
          const borderColor =
            tone === "error"
              ? "border-rose-200"
              : tone === "warning"
                ? "border-amber-200"
                : "border-slate-200";

          return (
            <div
              key={t.id}
              role="status"
              className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border ${borderColor} bg-white px-3.5 py-3 text-xs shadow-lg`}
            >
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} />
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-slate-900">{t.title}</div>
                {t.description && (
                  <div className="mt-0.5 text-slate-600">{t.description}</div>
                )}
              </div>
              {t.onUndo && (
                <button
                  type="button"
                  onClick={() => {
                    dismissToast(t.id);
                    void t.onUndo?.();
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-100 px-2 py-1 font-semibold text-teal-700 hover:bg-teal-50"
                >
                  <Undo2 className="h-3 w-3" />
                  Undo
                </button>
              )}
              {t.onAction && t.actionLabel && (
                <button
                  type="button"
                  onClick={() => {
                    dismissToast(t.id);
                    void t.onAction?.();
                  }}
                  className="shrink-0 rounded-md bg-teal-50 px-2 py-1 font-semibold text-teal-700 hover:bg-teal-100"
                >
                  {t.actionLabel}
                </button>
              )}
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => dismissToast(t.id)}
                className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </UiFeedbackContext.Provider>
  );
}
