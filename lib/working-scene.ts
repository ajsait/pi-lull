// pi-lull - shared shape of a working scene: a small animation that replaces Pi's
// working row while the agent runs.
//
// Copyright (c) 2026 Kun Chen and Alvi Sait. MIT License - see LICENSE.
// The widget pattern (tick scheduler, freeze on dispose) follows Pi Calm's boat.
//
// A scene's motion is driven by ticks, not timestamps (only the elapsed-time label
// reads the clock), and it rebuilds every frame from its state and the given
// width, so resizes need no extra handling. It must always return the same number
// of rows so the editor below never jumps. Presentation only.
//
// Pi renders widgets without catching errors, so the widget fences every call into
// the scene: on the first error it goes blank, stops its timer and reports once
// through onError, and Pi keeps running.

import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";
import type { Component, TUI } from "@earendil-works/pi-tui";

export type LullWorkingScene = {
  tickMs: number;
  tick(): void;
  render(width: number, theme: Theme): string[];
  /** A new agent run started (the scene is about to be shown). */
  runStarted?(): void;
  toolFinished?(isError: boolean): void;
  /** A new session: back to the first frame. */
  reset(): void;
};

/** "Working · 12s", or "Working · 1m 05s" past a minute. */
export function workingLabel(startedAt: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  const time = seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
  return `Working · ${time}`;
}

/** Fixed-width cell canvas: one colour per cell, joined into rows with few escape codes. */
export function createCanvas(width: number, height: number) {
  const chars = Array.from({ length: height }, () => Array<string>(width).fill(" "));
  const colors = Array.from({ length: height }, () => Array<ThemeColor | undefined>(width).fill(undefined));
  return {
    put(row: number, col: number, text: string, color?: ThemeColor) {
      for (let i = 0; i < text.length; i++) {
        const c = col + i;
        if (row < 0 || row >= height || c < 0 || c >= width) continue;
        chars[row]![c] = text[i]!;
        colors[row]![c] = color;
      }
    },
    rows(theme: Theme): string[] {
      return chars.map((line, row) => {
        let out = "";
        let run = "";
        let runColor: ThemeColor | undefined;
        const flush = () => {
          if (!run) return;
          out += runColor ? theme.fg(runColor, run) : run;
          run = "";
        };
        for (let c = 0; c < width; c++) {
          const color = colors[row]![c];
          if (color !== runColor) {
            flush();
            runColor = color;
          }
          run += line[c];
        }
        flush();
        return out.trimEnd();
      });
    },
  };
}

/**
 * The temporary widget. Disposing it freezes the scene; the next run resumes it.
 * onError is called at most once, outside Pi's render pass.
 */
export function createLullSceneWidget(
  tui: TUI,
  theme: Theme,
  scene: LullWorkingScene,
  onError: (error: unknown) => void,
): Component & { dispose(): void } {
  let stopped = false;
  const stop = () => {
    stopped = true;
    clearInterval(timer);
  };
  const fail = (error: unknown) => {
    if (stopped) return;
    stop();
    // Never change widgets from inside Pi's render pass.
    setTimeout(() => onError(error), 0);
  };
  const timer = setInterval(() => {
    if (stopped) return;
    try {
      scene.tick();
    } catch (error) {
      fail(error);
    }
    tui.requestRender();
  }, scene.tickMs);
  // The animation must never keep Pi's process alive on its own.
  timer.unref?.();
  return {
    render: (width) => {
      if (stopped) return [];
      try {
        return scene.render(width, theme);
      } catch (error) {
        fail(error);
        return [];
      }
    },
    invalidate: () => {},
    dispose: stop,
  };
}
