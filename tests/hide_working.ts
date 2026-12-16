// pi-lull test fixture: another extension that hides Pi's working row, as Pi's
// border-status-editor example does. Loaded only by tests/lull_test.py.
//
// Copyright (c) 2026 Alvi Sait. MIT License - see LICENSE.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI): void {
  pi.on("session_start", (_event, ctx) => ctx.ui.setWorkingVisible(false));
}
