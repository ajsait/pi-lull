// pi-lull working scene: a zen garden that records the run.
//
// Copyright (c) 2026 Kun Chen and Alvi Sait. MIT License - see LICENSE.
//
// A rake drags slowly back and forth across the sand, leaving lines behind it
// (≈ on one pass, ~ on the next). Every finished tool sets a stone where the rake
// is: green for a success, red for a failure. A new stone sends out a ripple,
// then keeps a raked ring around it. Each run starts with fresh sand, so by the
// end the line is a small picture of the run.
//
//                     /
//  ≈≈≈≈(●)≈≈≈≈( ● )≈≈≈ш · · · · · · · · ·   Working · 12s

import type { LullWorkingScene } from "../working-scene.ts";
import { createCanvas, workingLabel } from "../working-scene.ts";

const TICK_MS = 150;
const RAKE_EVERY = 4; // ticks per column: 0.6 s, calm but clearly moving
const PATTERNS = ["≈", "~"];
const RIPPLE_TICKS = 8; // a new stone's wide ripple, before it settles into a ring
const LABEL_WIDTH = "Working · 00m 00s".length + 3; // kept clear at the right end of the sand row

export function createGardenScene(): LullWorkingScene {
  let ticks = 0;
  let startedAt = Date.now();
  let rake = 0;
  let dir = 1;
  let pass = 0;
  let width = 0;
  let raked: (string | undefined)[] = [];
  let stones: { col: number; failed: boolean; born: number }[] = [];

  const clear = () => {
    startedAt = Date.now();
    rake = 0;
    dir = 1;
    pass = 0;
    raked = [];
    stones = [];
  };

  // Room on each side for the ripple, and never touching another stone's.
  const freeAt = (col: number) => col >= 2 && col < width - 2 && stones.every((s) => Math.abs(s.col - col) > 4);

  return {
    tickMs: TICK_MS,
    reset: clear,
    runStarted: clear,

    toolFinished(failed) {
      // Prefer the rake's spot, else the nearest free spot behind it.
      for (let back = 0; back < width; back++) {
        const col = rake - dir * back;
        if (freeAt(col)) {
          stones.push({ col, failed, born: ticks });
          return;
        }
      }
    },

    tick() {
      ticks += 1;
      if (ticks % RAKE_EVERY !== 0 || width <= 1) return;
      raked[rake] = PATTERNS[pass % PATTERNS.length];
      rake += dir;
      if (rake >= width - 1 || rake <= 0) {
        rake = Math.max(0, Math.min(width - 1, rake));
        dir = -dir;
        pass += 1;
      }
    },

    render(w, theme) {
      if (w <= 0) return ["", ""];
      const canvas = createCanvas(w, 2);
      // The garden stops short of the label, so the rake never runs over it.
      const showLabel = w >= LABEL_WIDTH + 20;
      width = showLabel ? w - LABEL_WIDTH : w;
      rake = Math.min(rake, width - 1);
      const label = workingLabel(startedAt);
      if (showLabel) canvas.put(1, w - label.length, label, "muted");

      // Raked sand reads stronger than the untouched sand ahead of the rake.
      for (let col = 0; col < width; col++) {
        const sand = raked[col];
        if (sand) canvas.put(1, col, sand, "muted");
        else if (col % 2 === 0) canvas.put(1, col, "·", "dim");
      }

      let rakeOnStone = false;
      for (const stone of stones) {
        if (stone.col >= width) continue;
        const reach = ticks - stone.born < RIPPLE_TICKS ? 2 : 1;
        if (reach === 2) canvas.put(1, stone.col - 1, " ");
        if (reach === 2) canvas.put(1, stone.col + 1, " ");
        canvas.put(1, stone.col - reach, "(", "dim");
        canvas.put(1, stone.col + reach, ")", "dim");
        canvas.put(1, stone.col, "●", stone.failed ? "error" : "success");
        if (Math.abs(stone.col - rake) <= reach) rakeOnStone = true;
      }

      // The rake lifts over a stone and its ring rather than covering them.
      if (!rakeOnStone) canvas.put(1, rake, "ш");
      canvas.put(0, rake + dir, dir > 0 ? "/" : "\\");
      return canvas.rows(theme);
    },
  };
}
