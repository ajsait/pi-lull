// pi-lull working scene: a Newton's cradle.
//
// Copyright (c) 2026 Kun Chen and Alvi Sait. MIT License - see LICENSE.
//
// Five balls swing forever: the left ball swings in, clicks, and the right ball
// swings out, hanging a beat at the top of each swing. Beside it, the elapsed
// time and a running tally of tools. A finished tool flashes the balls green,
// a failed tool red.
//
//  ╶─┬┬┬┬┬─╴
//    ╱││││     Working · 12s
//   ● ●●●●     4 done · 1 failed

import type { LullWorkingScene } from "../working-scene.ts";
import { createCanvas, workingLabel } from "../working-scene.ts";

const TICK_MS = 110;
// Swing positions: -2/-1 left ball out, 0 at rest, 1/2 right ball out. Repeats
// at the ends make the balls hang at the top of each swing, like real gravity.
const SWING = [-2, -2, -2, -2, -1, 0, 1, 2, 2, 2, 2, 1, 0, -1];
const LEFT = 1; // column of the frame
const FRAME = "╶─┬┬┬┬┬─╴";
const FIRST_PIVOT = LEFT + 2;
const TEXT = LEFT + FRAME.length + 3;

export function createCradleScene(): LullWorkingScene {
  let ticks = 0;
  let startedAt = Date.now();
  let done = 0;
  let failed = 0;
  let flash: { color: "success" | "error"; ticks: number } | undefined;

  const clear = () => {
    startedAt = Date.now();
    done = 0;
    failed = 0;
    flash = undefined;
  };

  return {
    tickMs: TICK_MS,
    reset() {
      ticks = 0;
      clear();
    },
    runStarted: clear,
    toolFinished(isError) {
      if (isError) failed += 1;
      else done += 1;
      flash = { color: isError ? "error" : "success", ticks: 6 };
    },
    tick() {
      ticks += 1;
      if (flash && --flash.ticks <= 0) flash = undefined;
    },

    render(width, theme) {
      if (width <= 0) return ["", "", ""];
      const canvas = createCanvas(width, 3);
      const swing = SWING[ticks % SWING.length]!;
      const ball = flash?.color ?? "accent";

      canvas.put(0, LEFT, FRAME, "muted");
      for (let i = 0; i < 5; i++) {
        const pivot = FIRST_PIVOT + i;
        const out = (i === 0 && swing < 0) || (i === 4 && swing > 0) ? Math.abs(swing) : 0;
        if (!out) {
          canvas.put(1, pivot, "│", "dim");
          canvas.put(2, pivot, "●", ball);
          continue;
        }
        // The string leans out from its pivot; the ball hangs one column further.
        const side = i === 0 ? -1 : 1;
        canvas.put(1, pivot + side * (out - 1), side < 0 ? "╱" : "╲", "dim");
        canvas.put(2, pivot + side * out, "●", ball);
      }

      canvas.put(1, TEXT, workingLabel(startedAt), "muted");
      if (done || failed) {
        const tally = `${done} done`;
        canvas.put(2, TEXT, tally, "dim");
        if (failed) canvas.put(2, TEXT + tally.length, ` · ${failed} failed`, "error");
      }
      return canvas.rows(theme);
    },
  };
}
