"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  CheckCircle2,
  Download,
  PlusSquare,
  Share,
  Smartphone,
  X,
} from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

interface PwaInstallContextValue {
  isInstalled: boolean;
  isIos: boolean;
  canInstall: boolean;
  showHomeBanner: boolean;
  dismissHomeBanner: () => void;
  triggerInstall: () => Promise<void>;
}

const PwaInstallContext = createContext<PwaInstallContextValue>({
  isInstalled: false,
  isIos: false,
  canInstall: false,
  showHomeBanner: false,
  dismissHomeBanner: () => {},
  triggerInstall: async () => {},
});

export function usePwaInstall() {
  return useContext(PwaInstallContext);
}

const DISMISS_KEY = "envelo_pwa_install_dismissed_v1";
const DISMISS_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function detectStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    nav.standalone === true
  );
}

function detectIos(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  const isClassicIos = /iPhone|iPad|iPod/i.test(ua);
  // Modern iPadOS Safari identifies as MacIntel with touch points
  const isIpadOs =
    /Macintosh/i.test(ua) &&
    typeof window.navigator.maxTouchPoints === "number" &&
    window.navigator.maxTouchPoints > 1;
  return isClassicIos || isIpadOs;
}

function isDismissedRecently(): boolean {
  try {
    const raw = window.localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return false;
    return Date.now() - ts < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

export function PwaInstallProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(true);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);

  useEffect(() => {
    setIsInstalled(detectStandalone());
    setIsIos(detectIos());
    setDismissed(isDismissedRecently());

    const mq = window.matchMedia("(display-mode: standalone)");
    const onDisplayChange = () => setIsInstalled(detectStandalone());
    mq.addEventListener?.("change", onDisplayChange);

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setIosGuideOpen(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);

    return () => {
      mq.removeEventListener?.("change", onDisplayChange);
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const dismissHomeBanner = useCallback(() => {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // ignore storage errors
    }
  }, []);

  const triggerInstall = useCallback(async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      try {
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === "accepted") {
          setDeferredPrompt(null);
        }
      } catch {
        // ignore prompt errors
      }
      return;
    }
    if (isIos) {
      setIosGuideOpen(true);
    }
  }, [deferredPrompt, isIos]);

  const canInstall = !isInstalled && (Boolean(deferredPrompt) || isIos);
  const showHomeBanner = canInstall && !dismissed;

  return (
    <PwaInstallContext.Provider
      value={{
        isInstalled,
        isIos,
        canInstall,
        showHomeBanner,
        dismissHomeBanner,
        triggerInstall,
      }}
    >
      {children}

      {/* Visual iOS / iPadOS "Add to Home Screen" Guide Sheet */}
      <Dialog.Root open={iosGuideOpen} onOpenChange={setIosGuideOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px]" />
          <Dialog.Content className="fixed right-0 bottom-0 left-0 z-50 mx-auto w-full max-w-md rounded-t-3xl border-t border-slate-200 bg-white px-5 pt-4 shadow-2xl md:top-1/2 md:bottom-auto md:-translate-y-1/2 md:rounded-3xl md:border">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300 md:hidden" />

            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/icon-192.png"
                  alt="Envelo"
                  className="h-12 w-12 rounded-2xl shadow-xs"
                />
                <div>
                  <Dialog.Title className="text-base font-extrabold text-slate-900">
                    Install Envelo
                  </Dialog.Title>
                  <Dialog.Description className="text-xs text-slate-500">
                    Add to your Home Screen for full-screen access
                  </Dialog.Description>
                </div>
              </div>
              <Dialog.Close className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200">
                <X className="h-4 w-4" />
              </Dialog.Close>
            </div>

            <ol className="mt-5 space-y-3 text-sm text-slate-700">
              <li className="flex items-center gap-3 rounded-2xl bg-slate-50 px-3.5 py-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                  <Share className="h-4.5 w-4.5" />
                </span>
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Step 1
                  </div>
                  <div className="font-medium text-slate-900">
                    Tap the <strong>Share</strong> button in your browser
                    toolbar
                  </div>
                </div>
              </li>

              <li className="flex items-center gap-3 rounded-2xl bg-slate-50 px-3.5 py-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                  <PlusSquare className="h-4.5 w-4.5" />
                </span>
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Step 2
                  </div>
                  <div className="font-medium text-slate-900">
                    Scroll down and tap <strong>Add to Home Screen</strong>
                  </div>
                </div>
              </li>

              <li className="flex items-center gap-3 rounded-2xl bg-slate-50 px-3.5 py-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <CheckCircle2 className="h-4.5 w-4.5" />
                </span>
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Step 3
                  </div>
                  <div className="font-medium text-slate-900">
                    Tap <strong>Add</strong> in the top-right corner
                  </div>
                </div>
              </li>
            </ol>

            <div
              className="mt-5"
              style={{
                paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))",
              }}
            >
              <button
                type="button"
                onClick={() => setIosGuideOpen(false)}
                className="w-full rounded-full bg-teal-600 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-teal-700"
              >
                Got it
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </PwaInstallContext.Provider>
  );
}

/**
 * Compact dismissible install card for the Home screen (mobile & tablet).
 * Automatically hides when already running as an installed PWA or dismissed.
 */
export function PwaInstallCard() {
  const { showHomeBanner, dismissHomeBanner, triggerInstall, isIos } =
    usePwaInstall();

  if (!showHomeBanner) return null;

  return (
    <div className="flex items-center justify-between gap-3 rounded-3xl border border-teal-200/80 bg-white p-3.5 shadow-2xs md:col-span-2">
      <div className="flex min-w-0 items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/icon-192.png"
          alt="Envelo"
          className="h-11 w-11 shrink-0 rounded-2xl shadow-2xs"
        />
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Smartphone className="h-3.5 w-3.5 shrink-0 text-teal-600" />
            <span className="truncate">Install Envelo App</span>
          </div>
          <p className="truncate text-xs text-slate-500">
            {isIos
              ? "Add to your Home Screen for full-screen access"
              : "Faster launch & full-screen app experience"}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={() => void triggerInstall()}
          className="inline-flex items-center gap-1.5 rounded-full bg-teal-600 px-3.5 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-teal-700 active:scale-95"
        >
          <Download className="h-3.5 w-3.5" />
          Install
        </button>
        <button
          type="button"
          aria-label="Dismiss install prompt"
          onClick={dismissHomeBanner}
          className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
