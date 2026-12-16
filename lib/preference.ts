// pi-lull - persisted on/off preference.
//
// Based on Pi Calm by Kun Chen, itself adapted from the Firstmate project.
// Copyright (c) 2026 Kun Chen and Alvi Sait. MIT License - see LICENSE.
//
// The preference lives in a plain local state file named "lull" directly under
// Pi's agent directory (~/.pi/agent by default, PI_CODING_AGENT_DIR when set).
// That directory is Pi runtime territory: this repository never tracks the
// state file and Home Manager never manages it. On/off files contain exactly
// "on\n" or "off\n"; anything else, including a missing or unreadable file,
// means off. Choice files (the working scene) contain one known value; anything
// else means the default.

import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import * as PiCodingAgent from "@earendil-works/pi-coding-agent";

export const LULL_PREFERENCE_FILE_NAME = "lull";
/** Second on/off file: show the program name of Bash calls ("Running git"). */
export const LULL_COMMANDS_FILE_NAME = "lull-commands";
/** Third on/off file: keep thinking visible while Lull is on. */
export const LULL_THINKING_FILE_NAME = "lull-thinking";
/** Choice file: the working scene shown instead of Pi's working row. */
export const LULL_SCENE_FILE_NAME = "lull-scene";

/**
 * Resolve Pi's agent directory through Pi's exported getAgentDir(), which
 * honors PI_CODING_AGENT_DIR and tilde expansion. If a future Pi stops
 * exporting it, fall back to the documented environment variable and default
 * path instead of failing.
 */
export function lullAgentDir(): string {
  if (typeof PiCodingAgent.getAgentDir === "function") return PiCodingAgent.getAgentDir();
  const envDir = process.env.PI_CODING_AGENT_DIR?.trim();
  if (envDir) return envDir;
  return join(homedir(), ".pi", "agent");
}

export function lullPreferencePath(name = LULL_PREFERENCE_FILE_NAME): string {
  return join(lullAgentDir(), name);
}

/** Load the persisted preference. Lull is off by default and on any read error. */
export function loadLullPreference(name = LULL_PREFERENCE_FILE_NAME): boolean {
  try {
    return readFileSync(lullPreferencePath(name), "utf8").trim() === "on";
  } catch {
    return false;
  }
}

/** Load a persisted choice; the fallback on a missing, unreadable or unknown value. */
export function loadLullChoice<T extends string>(name: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = readFileSync(lullPreferencePath(name), "utf8").trim();
    return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

/** Persist an on/off preference. See writeStateFile for the failure behaviour. */
export function persistLullPreference(active: boolean, name = LULL_PREFERENCE_FILE_NAME): void {
  writeStateFile(name, active ? "on" : "off");
}

/** Persist a choice such as the working scene. */
export function persistLullChoice(value: string, name: string): void {
  writeStateFile(name, value);
}

/**
 * Write a state file atomically (unique temp file plus rename) so a crashed
 * write never leaves a truncated file. A failure throws a clear error naming
 * the path so /lull can surface it instead of silently applying a change that
 * would not survive a restart.
 */
function writeStateFile(name: string, value: string): void {
  const path = lullPreferencePath(name);
  try {
    mkdirSync(dirname(path), { recursive: true });
    const temporaryPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temporaryPath, `${value}\n`, {
        encoding: "utf8",
        flag: "wx",
        mode: 0o600,
      });
      renameSync(temporaryPath, path);
    } finally {
      rmSync(temporaryPath, { force: true });
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`pi-lull could not persist its preference to ${path}: ${reason}`);
  }
}
