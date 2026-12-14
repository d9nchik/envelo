"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import {
  flushPerfReportToServer,
  setRemotePerfEnabled,
} from "@/lib/perf/client-metrics";

const PERIODIC_FLUSH_MS = 60_000;

export function PerfTelemetryBridge({ enabled }: { enabled: boolean }) {
  const pathname = usePathname();
  const prevPathRef = useRef<string | null>(null);

  useEffect(() => {
    setRemotePerfEnabled(enabled);
    if (!enabled) return;

    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        flushPerfReportToServer({
          route: prevPathRef.current ?? window.location.pathname,
          force: true,
        });
      }
    };

    const handlePageHide = () => {
      flushPerfReportToServer({
        route: prevPathRef.current ?? window.location.pathname,
        force: true,
      });
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        flushPerfReportToServer({
          route: prevPathRef.current ?? window.location.pathname,
        });
      }
    }, PERIODIC_FLUSH_MS);

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pagehide", handlePageHide);
      setRemotePerfEnabled(false);
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      prevPathRef.current = pathname;
      return;
    }
    const prev = prevPathRef.current;
    if (prev && prev !== pathname) {
      flushPerfReportToServer({ route: prev });
    }
    prevPathRef.current = pathname;
  }, [enabled, pathname]);

  return null;
}
