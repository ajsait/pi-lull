// pi-lull test fixture: frame-time probe. Wraps the fullscreen TUI's doRender()
// Copyright (c) 2026 Alvi Sait. MIT License - see LICENSE.
// and writes frame statistics to $LULL_PERF when /perf-dump runs. Loaded only by
// tests/lull_test.py (scenario "perf").
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { TuiAltScreen } from "@earendil-works/pi-tui";

const frames: number[] = [];

export default function (pi: ExtensionAPI): void {
  const proto = TuiAltScreen.prototype as unknown as { doRender(): void; __lullPerf?: boolean };
  if (!proto.__lullPerf) {
    const original = proto.doRender;
    proto.doRender = function (this: unknown): void {
      const start = performance.now();
      original.call(this);
      frames.push(performance.now() - start);
    };
    proto.__lullPerf = true;
  }
  pi.registerCommand("perf-reset", { description: "reset frame stats", handler: async () => void (frames.length = 0) });
  pi.registerCommand("perf-dump", {
    description: "write frame stats",
    handler: async () => {
      const sorted = [...frames].sort((a, b) => a - b);
      const pick = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
      writeFileSync(process.env.LULL_PERF ?? "/dev/null", JSON.stringify({ n: sorted.length, p50: pick(0.5), p95: pick(0.95), max: pick(1) }));
    },
  });
}
