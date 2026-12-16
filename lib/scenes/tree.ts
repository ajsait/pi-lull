// pi-lull working scene: a tree that grows through the run.
//
// Copyright (c) 2026 Kun Chen and Alvi Sait. MIT License - see LICENSE.
//
// Each run plants a seed. It sprouts and branches out over the first seconds,
// then every finished tool adds a leaf (every fifth a pink blossom). A failed
// tool drops a withered leaf at the foot of the tree. Once there are leaves,
// one now and then flutters off in the wind, so the scene keeps moving between
// tools. A full canopy sheds a leaf for each new one.
//
//     ♣♣♣\|/♣♣✿                      Working · 12s
//    ♣♣♣\_|_/♣♣♣     ♧
//  ________|___,__________________________________

import type { LullWorkingScene } from "../working-scene.ts";
import { createCanvas, workingLabel } from "../working-scene.ts";

const TICK_MS = 150;
const GROW_EVERY = 20; // ticks per growth stage: 3 s
const DRIFT_EVERY = 36; // ticks between idle drifting leaves: about 5 s
const TRUNK = 8; // column of the trunk

// Leaf slots around the branches, nearest first and alternating sides, as
// [row, offset from trunk]. The top row is narrower, so the crown is rounded.
const SLOTS: [number, number][] = [];
for (let d = 2; d <= 6; d++) {
  if (d <= 5) SLOTS.push([0, -d], [0, d]);
  if (d >= 3) SLOTS.push([1, -d], [1, d]);
}

export function createTreeScene(random: () => number = Math.random): LullWorkingScene {
  let ticks = 0;
  let runTicks = 0;
  let startedAt = Date.now();
  let leaves = 0;
  let withered: number[] = [];
  let drifting: { row: number; col: number; age: number }[] = [];

  const clear = () => {
    runTicks = 0;
    startedAt = Date.now();
    leaves = 0;
    withered = [];
    drifting = [];
  };

  const drift = () => {
    const shown = Math.min(leaves, SLOTS.length);
    if (!shown) return;
    const [row, offset] = SLOTS[Math.floor(random() * shown)]!;
    drifting.push({ row, col: TRUNK + offset + 1, age: 0 });
  };

  return {
    tickMs: TICK_MS,
    reset() {
      ticks = 0;
      clear();
    },
    runStarted: clear,

    toolFinished(failed) {
      if (failed) {
        // Scatter withered leaves near the roots without stacking them.
        for (let tries = 0; tries < 6; tries++) {
          const col = TRUNK + 2 + Math.floor(random() * 10);
          if (!withered.includes(col)) {
            withered.push(col);
            break;
          }
        }
        return;
      }
      leaves += 1;
      if (leaves > SLOTS.length) drift();
    },

    tick() {
      ticks += 1;
      runTicks += 1;
      if (runTicks % DRIFT_EVERY === 0 && leaves >= 3) drift();
      for (const leaf of drifting) {
        leaf.age += 1;
        if (leaf.age % 2 === 0) leaf.col += 1;
        if (leaf.age % 6 === 0 && leaf.row < 2) leaf.row += 1;
      }
    },

    render(width, theme) {
      if (width <= 0) return ["", "", ""];
      drifting = drifting.filter((leaf) => leaf.col < width);
      const canvas = createCanvas(width, 3);
      const stage = Math.min(3, Math.floor(runTicks / GROW_EVERY));
      const wood = "muted";

      const label = workingLabel(startedAt);
      if (width > TRUNK + 10 + label.length) canvas.put(0, width - label.length, label, "muted");

      canvas.put(2, 0, "_".repeat(width), "dim");
      for (const col of withered) canvas.put(2, col, ",", "error");
      // Drifting leaves first, so they pass behind the trunk and branches. They
      // flutter between a full and an outlined leaf as they tumble.
      for (const leaf of drifting) canvas.put(leaf.row, leaf.col, leaf.age % 4 < 2 ? "♣" : "♧", "success");

      if (stage === 0) canvas.put(2, TRUNK, ".", "success");
      if (stage >= 1) canvas.put(2, TRUNK, "|", wood);
      if (stage === 1) canvas.put(1, TRUNK, ",", "success");
      if (stage === 2) canvas.put(1, TRUNK - 1, "\\|/", wood);
      if (stage === 3) {
        canvas.put(0, TRUNK - 1, "\\|/", wood);
        canvas.put(1, TRUNK - 2, "\\_|_/", wood);
        const shown = Math.min(leaves, SLOTS.length);
        for (let i = 0; i < shown; i++) {
          const [row, offset] = SLOTS[i]!;
          const blossom = (i + 1) % 5 === 0;
          canvas.put(row, TRUNK + offset, blossom ? "✿" : "♣", blossom ? "accent" : "success");
        }
      }
      return canvas.rows(theme);
    },
  };
}
