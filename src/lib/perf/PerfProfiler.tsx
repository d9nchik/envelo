"use client";

import React, { Profiler, useEffect, useState } from "react";
import {
  isPerfEnabled,
  recordReactRender,
  subscribePerfEnabled,
} from "./client-metrics";

const handleRender: React.ProfilerOnRenderCallback = (
  id,
  phase,
  actualDuration,
) => {
  recordReactRender(id, phase, actualDuration);
};

export function PerfProfiler({
  id,
  children,
}: {
  id: string;
  children: React.ReactNode;
}) {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    setEnabled(isPerfEnabled());
    return subscribePerfEnabled(() => {
      setEnabled(isPerfEnabled());
    });
  }, []);

  if (!enabled) {
    return <>{children}</>;
  }

  return (
    <Profiler id={id} onRender={handleRender}>
      {children}
    </Profiler>
  );
}
