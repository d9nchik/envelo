const SWEEP_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes
const INITIAL_DELAY_MS = 30 * 1000; // 30 seconds after server start

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NODE_ENV === "test" || process.env.VITEST) return;
  if (process.env.DISABLE_NOTIFICATION_SCHEDULER === "true") return;

  const globalState = globalThis as typeof globalThis & {
    __enveloNotifSchedulerStarted?: boolean;
    __enveloNotifSweepBusy?: boolean;
  };
  if (globalState.__enveloNotifSchedulerStarted) return;
  globalState.__enveloNotifSchedulerStarted = true;

  const runSweep = async () => {
    if (globalState.__enveloNotifSweepBusy) return;
    globalState.__enveloNotifSweepBusy = true;
    try {
      const { runScheduledNotificationSweep } = await import(
        "@/server/services/notification.service"
      );
      await runScheduledNotificationSweep();
    } catch (err) {
      console.error("[envelo:notifications] Scheduled sweep failed:", err);
    } finally {
      globalState.__enveloNotifSweepBusy = false;
    }
  };

  const initialTimer = setTimeout(() => {
    void runSweep();
  }, INITIAL_DELAY_MS);
  initialTimer.unref?.();

  const interval = setInterval(() => {
    void runSweep();
  }, SWEEP_INTERVAL_MS);
  interval.unref?.();
}
