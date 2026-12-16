// pi-lull - a standalone conversation-presentation toggle for Pi.
//
// Based on Pi Calm by Kun Chen, itself adapted from the Firstmate project.
// Copyright (c) 2026 Kun Chen and Alvi Sait. MIT License - see LICENSE.
//
// Verified against Pi 1.10.0. While Lull is on:
// - thinking is hidden (./lib/thinking.ts);
// - every tool row becomes one compact status line with elapsed time, runs of
//   successes fold into one summary, and failures keep a short error excerpt;
//   click or Ctrl+O expands, and ungrouped runs can be regrouped (./lib/tool-rows.ts);
// - optionally, a working scene replaces Pi's working row (./lib/working-row.ts).
// User, assistant and steering messages, approval dialogs, Pi's working row (unless
// a scene is chosen) and the footer render exactly as stock Pi. ./lib/preference.ts
// owns the state files.
//
//   /lull            toggle Lull; /lull on, /lull off set it explicitly
//   /lull thinking   toggle showing thinking while Lull is on
//   /lull commands   toggle showing Bash program names ("Running git")
//   /lull scene X    working scene: garden, cradle, tree or stock (Pi's row)
//
// Lull changes presentation only. It never intercepts, transforms or reorders
// input, tool execution, tool results, model context, session storage, token
// usage, permissions, compaction or export data. If a future Pi removes a patched
// seam, only that adapter is skipped, with one diagnostic. Tests: ./tests/run.sh;
// usage and rollback: ./README.md.
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  LULL_COMMANDS_FILE_NAME,
  LULL_SCENE_FILE_NAME,
  LULL_THINKING_FILE_NAME,
  loadLullChoice,
  loadLullPreference,
  persistLullChoice,
  persistLullPreference,
} from "./lib/preference.ts";
import { installLullThinkingLayout } from "./lib/thinking.ts";
import { installLullToolRows } from "./lib/tool-rows.ts";
import { createLullWorkingRow, isSceneName, SCENE_NAMES, type LullWorkingRow } from "./lib/working-row.ts";
import {
  lullHidesThinking,
  lullPresentationIsActive,
  lullShowsProgramNames,
  lullShowsThinking,
  setLullPresentation,
  setLullProgramNames,
  setLullShowThinking,
  setLullUi,
} from "./lib/visibility.ts";

function installAdapter(name: string, install: () => void): void {
  try {
    install();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`pi-lull: ${name} presentation adapter unavailable, skipping. ${reason}`);
  }
}

// Re-render the transcript. setHiddenThinkingLabel() makes Pi re-run every
// assistant message through updateContent (and so through the thinking adapter)
// and request a render; tool rows read the Lull flags at render time. The working
// row shows or hides its scene.
function applyPresentation(ctx: ExtensionContext, workingRow: LullWorkingRow): void {
  setLullUi(ctx.ui);
  ctx.ui.setHiddenThinkingLabel(lullHidesThinking() ? "" : undefined);
  workingRow.apply(ctx.ui, lullPresentationIsActive());
}

const SCENE_DESCRIPTIONS: Record<(typeof SCENE_NAMES)[number], string> = {
  garden: "A zen garden: a stone per tool, green or red",
  cradle: "A Newton's cradle with elapsed time and a tool tally",
  tree: "A tree that grows a leaf per tool",
  stock: "Pi's own working row",
};

// Secondary on/off settings, each saved in its own file under Pi's agent directory.
const SETTINGS = {
  commands: {
    file: LULL_COMMANDS_FILE_NAME,
    get: lullShowsProgramNames,
    set: setLullProgramNames,
    describe: (on: boolean) => (on ? "showing Bash program names" : "hiding Bash program names"),
  },
  thinking: {
    file: LULL_THINKING_FILE_NAME,
    get: lullShowsThinking,
    set: setLullShowThinking,
    describe: (on: boolean) => (on ? "showing thinking" : "hiding thinking"),
  },
} as const;

const ARGUMENTS = [
  { value: "on", label: "on", description: "Turn Lull on" },
  { value: "off", label: "off", description: "Turn Lull off (stock Pi view)" },
  { value: "thinking", label: "thinking", description: "Toggle showing thinking while Lull is on" },
  { value: "commands", label: "commands", description: "Toggle Bash program names (Running git)" },
  ...SCENE_NAMES.map((name) => ({
    value: `scene ${name}`,
    label: `scene ${name}`,
    description: SCENE_DESCRIPTIONS[name],
  })),
];
const USAGE = "/lull [on|off|thinking|commands|scene <name>]";

export default function (pi: ExtensionAPI) {
  installAdapter("thinking", installLullThinkingLayout);
  installAdapter("tool-rows", installLullToolRows);
  // One working row per extension lifetime, so /reload never leaves a stray timer.
  const workingRow = createLullWorkingRow();

  pi.on("session_start", (_event, ctx) => {
    setLullPresentation(loadLullPreference());
    for (const setting of Object.values(SETTINGS)) setting.set(loadLullPreference(setting.file));
    workingRow.reset();
    workingRow.setScene(loadLullChoice(LULL_SCENE_FILE_NAME, SCENE_NAMES, "stock"));
    applyPresentation(ctx, workingRow);
  });

  // One agent run spans agent_start to agent_settled (also emitted on abort and failure).
  pi.on("agent_start", (_event, ctx) => {
    workingRow.setAgentRunning(true);
    workingRow.apply(ctx.ui, lullPresentationIsActive());
  });
  pi.on("agent_settled", (_event, ctx) => {
    workingRow.setAgentRunning(false);
    workingRow.apply(ctx.ui, lullPresentationIsActive());
  });
  pi.on("session_shutdown", (_event, ctx) => {
    workingRow.setAgentRunning(false);
    workingRow.apply(ctx.ui, lullPresentationIsActive());
  });
  pi.on("tool_execution_end", (event) => workingRow.toolFinished(event.isError));

  pi.registerCommand("lull", {
    description: `Lull: compact tool calls, hide thinking. ${USAGE}`,
    // No suggestion once an argument is typed in full, so Enter runs the command.
    getArgumentCompletions: (prefix: string) => {
      const typed = prefix.trim();
      const matches = ARGUMENTS.filter((arg) => arg.value.startsWith(typed) && arg.value !== typed);
      return matches.length ? matches : null;
    },
    handler: async (args, ctx) => {
      const arg = args.trim();
      if (arg === "scene" || arg.startsWith("scene ")) {
        const name = arg.slice("scene".length).trim();
        if (!isSceneName(name)) {
          const level = name ? "warning" : "info";
          ctx.ui.notify(`Lull: /lull scene [${SCENE_NAMES.join("|")}]. Current: ${workingRow.scene()}.`, level);
          return;
        }
        persistLullChoice(name, LULL_SCENE_FILE_NAME);
        workingRow.setScene(name);
        applyPresentation(ctx, workingRow);
        const note = name !== "stock" && !lullPresentationIsActive() ? " (shown while Lull is on)" : "";
        ctx.ui.notify(`Lull: working scene ${name}${note}`, "info");
        return;
      }
      if (arg === "commands" || arg === "thinking") {
        const setting = SETTINGS[arg];
        const next = !setting.get();
        persistLullPreference(next, setting.file);
        setting.set(next);
        applyPresentation(ctx, workingRow);
        ctx.ui.notify(`Lull: ${setting.describe(next)}`, "info");
        return;
      }
      if (arg && arg !== "on" && arg !== "off") {
        ctx.ui.notify(`Lull: unknown argument "${arg}". Use ${USAGE}.`, "warning");
        return;
      }
      const active = arg ? arg === "on" : !lullPresentationIsActive();
      // Persist first, so a failed write surfaces instead of silently reverting on restart.
      persistLullPreference(active);
      setLullPresentation(active);
      applyPresentation(ctx, workingRow);
    },
  });
}
