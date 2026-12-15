// pi-lull - a standalone conversation-presentation toggle for Pi.
//
// Based on Pi Calm by Kun Chen, itself adapted from the Firstmate project.
// Copyright (c) 2026 Kun Chen and Alvi Sait. MIT License - see LICENSE.
//
// Verified against Pi 1.10.0. While Lull is on:
// - thinking is hidden (./lib/thinking.ts);
// - every tool row becomes one compact status line with elapsed time, runs of
//   successes fold into one summary, and failures keep a short error excerpt;
//   click or Ctrl+O expands, and ungrouped runs can be regrouped (./lib/tool-rows.ts).
// User, assistant and steering messages, approval dialogs, Pi's working indicator
// and the footer render exactly as stock Pi. ./lib/preference.ts owns the state files.
//
//   /lull            toggle Lull; /lull on, /lull off set it explicitly
//   /lull thinking   toggle showing thinking while Lull is on
//   /lull commands   toggle showing Bash program names ("Running git")
//
// Lull changes presentation only. It never intercepts, transforms or reorders
// input, tool execution, tool results, model context, session storage, token
// usage, permissions, compaction or export data. If a future Pi removes a patched
// seam, only that adapter is skipped, with one diagnostic. Tests: ./tests/run.sh;
// usage and rollback: ./README.md.
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  LULL_COMMANDS_FILE_NAME,
  LULL_THINKING_FILE_NAME,
  loadLullPreference,
  persistLullPreference,
} from "./lib/preference.ts";
import { installLullThinkingLayout } from "./lib/thinking.ts";
import { installLullToolRows } from "./lib/tool-rows.ts";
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
// and request a render; tool rows read the Lull flags at render time.
function applyPresentation(ctx: ExtensionContext): void {
  setLullUi(ctx.ui);
  ctx.ui.setHiddenThinkingLabel(lullHidesThinking() ? "" : undefined);
}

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
];

export default function (pi: ExtensionAPI) {
  installAdapter("thinking", installLullThinkingLayout);
  installAdapter("tool-rows", installLullToolRows);

  pi.on("session_start", (_event, ctx) => {
    setLullPresentation(loadLullPreference());
    for (const setting of Object.values(SETTINGS)) setting.set(loadLullPreference(setting.file));
    applyPresentation(ctx);
  });

  pi.registerCommand("lull", {
    description: "Lull: compact tool calls, hide thinking. /lull [on|off|thinking|commands]",
    // No suggestion once an argument is typed in full, so Enter runs the command.
    getArgumentCompletions: (prefix: string) => {
      const typed = prefix.trim();
      const matches = ARGUMENTS.filter((arg) => arg.value.startsWith(typed) && arg.value !== typed);
      return matches.length ? matches : null;
    },
    handler: async (args, ctx) => {
      const arg = args.trim();
      if (arg === "commands" || arg === "thinking") {
        const setting = SETTINGS[arg];
        const next = !setting.get();
        persistLullPreference(next, setting.file);
        setting.set(next);
        applyPresentation(ctx);
        ctx.ui.notify(`Lull: ${setting.describe(next)}`, "info");
        return;
      }
      if (arg && arg !== "on" && arg !== "off") {
        ctx.ui.notify(`Lull: unknown argument "${arg}". Use /lull [on|off|thinking|commands].`, "warning");
        return;
      }
      const active = arg ? arg === "on" : !lullPresentationIsActive();
      // Persist first, so a failed write surfaces instead of silently reverting on restart.
      persistLullPreference(active);
      setLullPresentation(active);
      applyPresentation(ctx);
    },
  });
}
