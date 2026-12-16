// pi-lull - working scenes in place of Pi's working row.
//
// Copyright (c) 2026 Kun Chen and Alvi Sait. MIT License - see LICENSE.
//
// Scene "stock" (the default) leaves Pi's "⠋ Working" row alone. Any other scene
// hides it and shows an animation from ./scenes instead, for one whole agent run
// (agent_start to agent_settled), so it does not flicker between tool calls.
// Scenes only appear while Lull is on; /lull off restores Pi's row at once.
// This module is Lull's only caller of setWorkingVisible() and owns the scene
// widget. Both are public extension APIs, so no Pi internals are patched here.
// Pi's working-row visibility is global, so it is only touched when a scene
// appears or goes: with "stock", another extension's choice is left alone. A
// scene that throws is dropped for this extension lifetime, with one diagnostic.

import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { createCradleScene } from "./scenes/cradle.ts";
import { createGardenScene } from "./scenes/garden.ts";
import { createTreeScene } from "./scenes/tree.ts";
import { createLullSceneWidget, type LullWorkingScene } from "./working-scene.ts";

const SCENES = {
  garden: createGardenScene,
  cradle: createCradleScene,
  tree: createTreeScene,
} satisfies Record<string, () => LullWorkingScene>;

export const SCENE_NAMES = [...(Object.keys(SCENES) as (keyof typeof SCENES)[]), "stock"] as const;
export type SceneName = (typeof SCENE_NAMES)[number];

const WIDGET_KEY = "lull-working-scene";

export function isSceneName(value: string): value is SceneName {
  return (SCENE_NAMES as readonly string[]).includes(value);
}

export type LullWorkingRow = {
  scene(): SceneName;
  setScene(name: SceneName): void;
  /** Mark the start or end of an agent run and show or hide the scene to match. */
  setAgentRunning(running: boolean, ui: ExtensionUIContext, lullActive: boolean): void;
  toolFinished(isError: boolean): void;
  /** Start a new session: every scene back to its first frame. */
  reset(): void;
  /** Show the scene or Pi's row to match the current state. Call after any change. */
  apply(ui: ExtensionUIContext, lullActive: boolean): void;
};

export function createLullWorkingRow(): LullWorkingRow {
  let name: SceneName = "stock";
  let agentRunning = false;
  let shown: SceneName | undefined;
  const broken = new Set<SceneName>();
  // One instance per scene and extension lifetime, so a scene resumes where it stopped.
  const instances = new Map<SceneName, LullWorkingScene>();
  const current = (): LullWorkingScene | undefined => {
    if (name === "stock") return undefined;
    let scene = instances.get(name);
    if (!scene) instances.set(name, (scene = SCENES[name]()));
    return scene;
  };

  const apply = (ui: ExtensionUIContext, lullActive: boolean): void => {
    const next = lullActive && agentRunning && name !== "stock" && !broken.has(name) ? name : undefined;
    // Only install or remove the widget on a real change, so its timer never duplicates.
    if (next === shown) return;
    const wasShown = shown !== undefined;
    shown = next;
    const scene = current();
    const failed = (error: unknown) => {
      const reason = error instanceof Error ? error.message : String(error);
      console.error(`pi-lull: working scene "${next}" failed, showing Pi's working row instead. ${reason}`);
      if (next) broken.add(next);
      apply(ui, lullActive);
    };
    ui.setWidget(
      WIDGET_KEY,
      next && scene ? (tui, theme) => createLullSceneWidget(tui, theme, scene, failed) : undefined,
    );
    if (wasShown !== (next !== undefined)) ui.setWorkingVisible(next === undefined);
  };

  return {
    scene: () => name,
    setScene: (next) => {
      if (next === name) return;
      name = next;
      // Switching mid-run starts the new scene fresh rather than on a stale run.
      if (agentRunning) current()?.runStarted?.();
    },
    setAgentRunning: (running, ui, lullActive) => {
      if (running && !agentRunning) current()?.runStarted?.();
      agentRunning = running;
      apply(ui, lullActive);
    },
    toolFinished: (isError) => current()?.toolFinished?.(isError),
    reset: () => {
      agentRunning = false;
      for (const scene of instances.values()) scene.reset();
    },
    apply,
  };
}
