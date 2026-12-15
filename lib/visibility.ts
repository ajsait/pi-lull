// pi-lull - shared in-memory presentation state.
//
// Based on Pi Calm by Kun Chen, itself adapted from the Firstmate project.
// Copyright (c) 2026 Kun Chen and Alvi Sait. MIT License - see LICENSE.
//
// Presentation only: nothing here touches session, model-context or export data.
// HTML /export and /share do not use the TUI components Lull patches, so they
// always render the full stock transcript.

import type { ExtensionUIContext, Theme } from "@earendil-works/pi-coding-agent";

let active = false;
let programNames = false;
let showThinking = false;
let ui: ExtensionUIContext | undefined;

export function lullPresentationIsActive(): boolean {
  return active;
}

export function setLullPresentation(next: boolean): void {
  active = next;
}

/** `/lull thinking`: keep thinking visible while tool calls stay compact. */
export function setLullShowThinking(next: boolean): void {
  showThinking = next;
}

export function lullShowsThinking(): boolean {
  return showThinking;
}

/** True while Lull hides thinking blocks. */
export function lullHidesThinking(): boolean {
  return active && !showThinking;
}

/** Show the program name of Bash calls ("Running git") instead of "Running command". */
export function lullShowsProgramNames(): boolean {
  return programNames;
}

export function setLullProgramNames(next: boolean): void {
  programNames = next;
}

/** Pi does not export its live theme or Ctrl+O state, so index.ts hands over ctx.ui. */
export function setLullUi(next: ExtensionUIContext): void {
  ui = next;
}

export function lullTheme(): Theme | undefined {
  try {
    return ui?.theme;
  } catch {
    return undefined;
  }
}

/** Pi's global Ctrl+O tools-expanded state. */
export function lullToolsExpanded(): boolean {
  try {
    return ui?.getToolsExpanded() ?? false;
  } catch {
    return false;
  }
}
