// pi-lull - compact tool-row presentation adapter.
//
// Copyright (c) 2026 Alvi Sait. MIT License - see LICENSE.
//
// Verified against Pi 1.10.0. While Lull is on, every ToolExecutionComponent
// (built-in, extension and MCP tools; live rows and restored history) renders as
// one status line instead of its arguments and output:
//
//   ⠹ Running command · 12s        running, live elapsed time
//   ✓ Read src/app.ts · 0.3s       completed
//   ✗ Command failed · exit 1      failed, followed by the last lines of the error
//   ✓ 14 tools completed · 6 commands, 5 reads, 3 edits
//                                  three or more consecutive successes, folded
//
// Rows stack without blank lines between them, also across assistant turns that
// show nothing (thinking-only), so parallel and chained tools stay compact.
//
// Expanding: a click on a folded summary unfolds it into status lines under a
// "▾ 4 tools completed" header; a click on the header folds them back. A click on
// a status line (fullscreen mode) shows Pi's stock row, and another click collapses
// it. Ctrl+O shows every row in stock form; turning Ctrl+O off also regroups every
// unfolded run. Rows use Pi's own per-row expanded state.
//
// Only render() and handleMouse() are wrapped (via ./patch.ts); Pi still builds
// and updates the stock row, so turning Lull off restores it instantly.
// Container.addChild() is wrapped only to remember each tool row's parent, and the
// TUI's doRender() only to count frames. Tool execution, results, session data and
// model context are never touched.
import {
  AssistantMessageComponent,
  ToolExecutionComponent,
  type Theme,
  type ThemeColor,
} from "@earendil-works/pi-coding-agent";
import {
  Container,
  stripTerminalSequences,
  truncateToWidth,
  type Component,
  type TUI,
  type TuiMouseEvent,
  type TuiMouseEventResult,
} from "@earendil-works/pi-tui";
import { wrapMethod } from "./patch.ts";
import { lullPresentationIsActive, lullShowsProgramNames, lullTheme, lullToolsExpanded } from "./visibility.ts";

type Row = {
  toolName: string;
  args: unknown;
  cwd: string;
  outputPad: number;
  isPartial: boolean;
  executionStarted: boolean;
  result?: { content: Array<{ type: string; text?: string }>; isError: boolean; durationMs?: number };
  imageComponents: Component[];
  imageSpacers: Component[];
  toolDefinition?: { label?: string };
  expanded: boolean;
  setExpanded(expanded: boolean): void;
  ui: TUI;
};

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const ERROR_EXCERPT_LINES = 3;
/** Consecutive successful rows needed before they fold into one summary line. */
const MIN_FOLD = 3;

const startedAt = new WeakMap<object, number>();
// Rows whose compact rendering starts with a separating blank line, so a click
// on that blank line does not toggle the row.
const leadingBlank = new WeakSet<object>();
// Runs the user unfolded from a summary. A run stays unfolded until its header is
// clicked or Ctrl+O is turned off, which bumps `generation` and so drops every
// older group at once.
type Group = { members: Row[]; generation: number };
const groupOf = new WeakMap<object, Group>();
let generation = 0;
let lastToolsExpanded = false;
// Line index of a row's "▾" header, and how many lines precede a stock row's own
// lines, so clicks map to the right place.
const headerAt = new WeakMap<object, number>();
const stockOffset = new WeakMap<object, number>();

function unfoldedGroup(row: object): Group | undefined {
  const group = groupOf.get(row);
  return group && group.generation === generation ? group : undefined;
}

function syncToolsExpanded(): void {
  const expanded = lullToolsExpanded();
  if (lastToolsExpanded && !expanded) generation += 1;
  lastToolsExpanded = expanded;
}

function forgetLayout(row: object): void {
  const parent = parentOf.get(row);
  if (parent) layouts.delete(parent);
}

function refold(group: Group): void {
  forgetLayout(group.members[0]);
  for (const member of group.members) {
    groupOf.delete(member);
    if (member.expanded) member.setExpanded(false);
  }
}

// ---- layout: groups and folded runs ----------------------------------------
//
// One pass over a parent's children works out, for every tool row, whether it
// starts a visual group and which folded run it belongs to. The result is cached
// per frame: Lull counts frames by wrapping the TUI's doRender(), so every row
// rendered in one frame shares one O(n) pass instead of each scanning its run.

const parentOf = new WeakMap<object, { children: unknown[] }>();

type Layout = { frame: number; groupStarts: Set<object>; runs: Map<object, Row[]> };
const layouts = new WeakMap<object, Layout>();
let frameId = 0;
const framed = new WeakSet<object>();

/** Wrap doRender() on the prototype of this TUI once per load, to count frames. */
function countFrames(ui: TUI): boolean {
  const proto = Object.getPrototypeOf(ui) as object | null;
  if (!proto || typeof (proto as { doRender?: unknown }).doRender !== "function") return false;
  if (!framed.has(proto)) {
    wrapMethod<(...args: unknown[]) => unknown>(proto, "doRender", (original) =>
      function (this: unknown, ...args: unknown[]) {
        frameId += 1;
        return original.apply(this, args);
      },
    );
    framed.add(proto);
  }
  return true;
}

function isRow(component: unknown): component is ToolExecutionComponent {
  return component instanceof ToolExecutionComponent;
}

/** An assistant message that renders nothing (thinking-only under Lull). */
function isInvisible(component: unknown): boolean {
  if (!(component instanceof AssistantMessageComponent)) return false;
  const content = (component as unknown as { contentContainer?: { children?: unknown[] } }).contentContainer;
  return content?.children?.length === 0;
}

function finished(row: Row): boolean {
  return !!row.result && !row.isPartial;
}

function foldable(row: Row): boolean {
  return (
    !unfoldedGroup(row) && !row.expanded && finished(row) && !row.result?.isError && row.imageComponents.length === 0
  );
}

function computeLayout(children: unknown[], frame: number): Layout {
  // A batch is the tool rows of one assistant message (one parallel call set).
  // Its rows fold only once the whole batch has finished, so lines do not jump
  // around while siblings are still running.
  const batchOf = new Map<object, number>();
  const unfinishedBatches = new Set<number>();
  let batch = 0;
  for (const component of children) {
    if (component instanceof AssistantMessageComponent) batch += 1;
    else if (isRow(component)) {
      batchOf.set(component, batch);
      if (!finished(component as unknown as Row)) unfinishedBatches.add(batch);
    }
  }

  const groupStarts = new Set<object>();
  const runs = new Map<object, Row[]>();
  let previousIsRow = false;
  let run: Row[] = [];
  const close = () => {
    if (run.length >= MIN_FOLD) for (const member of run) runs.set(member, run);
    run = [];
  };
  for (const component of children) {
    if (isInvisible(component)) continue;
    if (!isRow(component)) {
      close();
      previousIsRow = false;
      continue;
    }
    if (!previousIsRow) groupStarts.add(component);
    previousIsRow = true;
    const row = component as unknown as Row;
    if (foldable(row) && !unfinishedBatches.has(batchOf.get(component) ?? -1)) run.push(row);
    else close();
  }
  close();
  return { frame, groupStarts, runs };
}

function layoutOf(row: Row): Layout | undefined {
  const parent = parentOf.get(row);
  if (!parent) return undefined;
  // Without a frame counter, recompute every time: slower but always correct.
  const frame = countFrames(row.ui) ? frameId : -1;
  const cached = layouts.get(parent);
  if (cached && cached.frame === frame && frame !== -1) return cached;
  const layout = computeLayout(parent.children, frame);
  layouts.set(parent, layout);
  return layout;
}

/** True unless the nearest visible component above is another tool row. */
function startsGroup(row: Row): boolean {
  return layoutOf(row)?.groupStarts.has(row) ?? true;
}

/** The folded run containing `row`, if any. */
function foldedRun(row: Row): Row[] | undefined {
  return layoutOf(row)?.runs.get(row);
}

// ---- elapsed-time ticker ---------------------------------------------------

// One 1s ticker per TUI keeps elapsed times moving while a row is running, even
// when nothing else (spinner, streaming) requests a render. It stops on the
// first tick after no running row was drawn.
const tickers = new Map<TUI, { seen: boolean; timer: ReturnType<typeof setInterval> }>();
function keepTicking(ui: TUI): void {
  const ticker = tickers.get(ui);
  if (ticker) {
    ticker.seen = true;
    return;
  }
  const timer = setInterval(() => {
    const current = tickers.get(ui);
    if (!current?.seen) {
      clearInterval(timer);
      tickers.delete(ui);
      return;
    }
    current.seen = false;
    ui.requestRender();
  }, 1000);
  timer.unref?.();
  tickers.set(ui, { seen: true, timer });
}

// ---- wording -----------------------------------------------------------------

function formatDuration(ms: number, precise: boolean): string {
  const seconds = ms / 1000;
  if (seconds < 60) return precise && seconds < 10 ? `${seconds.toFixed(1)}s` : `${Math.floor(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${String(Math.floor(seconds % 60)).padStart(2, "0")}s`;
}

function shortPath(path: string, cwd: string): string {
  if (cwd && path.startsWith(`${cwd}/`)) return path.slice(cwd.length + 1);
  const home = process.env.HOME;
  if (home && path.startsWith(`${home}/`)) return `~${path.slice(home.length)}`;
  return path;
}

/** A short target (file or directory) only; never commands, scripts or contents. */
function target(row: Row): string {
  const args = (row.args ?? {}) as Record<string, unknown>;
  const path = [args.path, args.file_path, args.filePath].find((value) => typeof value === "string");
  return typeof path === "string" && path.trim() ? shortPath(path.trim(), row.cwd) : "";
}

const WRAPPERS = new Set(["sudo", "env", "time", "exec", "nohup", "command", "builtin", "nice", "then", "do"]);

/**
 * The program a shell command runs ("git", "python3"), never its arguments.
 * Skips variable assignments, wrappers such as sudo, and leading `cd dir &&`.
 */
export function programName(command: unknown): string | undefined {
  if (typeof command !== "string") return undefined;
  for (const segment of command.split(/&&|\|\||[;\n|(]/)) {
    const words = segment.replace(/[()]/g, " ").trim().split(/\s+/).filter(Boolean);
    const base = (word: string) => word.split("/").pop() ?? "";
    while (words.length) {
      if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0])) words.shift();
      else if (WRAPPERS.has(base(words[0]))) {
        words.shift();
        while (words[0]?.startsWith("-")) words.shift(); // wrapper flags, e.g. sudo -E
      } else break;
    }
    const first = words[0];
    if (!first || first === "cd") continue;
    return /^[A-Za-z0-9._+-]{1,32}$/.test(base(first)) && !first.startsWith("-") ? base(first) : undefined;
  }
  return undefined;
}

// [running, completed, failed] wording per known tool; the target is appended.
const WORDING: Record<string, [string, string, string]> = {
  bash: ["Running command", "Command completed", "Command failed"],
  read: ["Reading", "Read", "Failed to read"],
  edit: ["Editing", "Edited", "Failed to edit"],
  write: ["Writing", "Wrote", "Failed to write"],
  grep: ["Searching", "Searched", "Search failed"],
  find: ["Finding files", "Found files", "Find failed"],
  ls: ["Listing", "Listed", "Failed to list"],
};

function wording(row: Row): [string, string, string] {
  if (row.toolName === "bash" && lullShowsProgramNames()) {
    const program = programName((row.args as { command?: unknown } | undefined)?.command);
    if (program) return [`Running ${program}`, `${program} completed`, `${program} failed`];
  }
  const known = WORDING[row.toolName];
  if (known) return known;
  const name = row.toolDefinition?.label || row.toolName;
  return [`Running ${name}`, `${name} completed`, `${name} failed`];
}

// Summary nouns: [singular, plural].
const NOUNS: Record<string, [string, string]> = {
  bash: ["command", "commands"],
  read: ["read", "reads"],
  edit: ["edit", "edits"],
  write: ["write", "writes"],
  grep: ["search", "searches"],
  find: ["find", "finds"],
  ls: ["listing", "listings"],
};

function summaryLine(rows: Row[], theme: Theme | undefined, header = false): string {
  const fg = (color: ThemeColor, text: string) => (theme ? theme.fg(color, text) : text);
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = NOUNS[row.toolName] ? row.toolName : row.toolDefinition?.label || row.toolName;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const parts = [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([key, count]) => `${count} ${NOUNS[key]?.[count === 1 ? 0 : 1] ?? key.toLowerCase()}`);
  const icon = header ? fg("dim", "▾") : fg("success", "✓");
  return `${icon} ${fg("muted", `${rows.length} tools completed`)}${fg("dim", ` · ${parts.join(", ")}`)}`;
}

function resultText(row: Row): string {
  return (row.result?.content ?? [])
    .flatMap((block) => (block.type === "text" && block.text ? [block.text] : []))
    .join("\n");
}

function errorExcerpt(row: Row): string[] {
  return stripTerminalSequences(resultText(row))
    .split("\n")
    .map((line) => line.replace(/\t/g, "  ").trimEnd())
    // The status line already carries the exit code.
    .filter((line) => line.trim() && !/^Command exited with code \d+$/.test(line.trim()))
    .slice(-ERROR_EXCERPT_LINES);
}

function statusLine(row: Row, theme: Theme | undefined): string {
  const fg = (color: ThemeColor, text: string) => (theme ? theme.fg(color, text) : text);
  const [running, completed, failed] = wording(row);
  const path = target(row);
  const label = (verb: string) => (path ? `${verb} ${path}` : verb);
  const sep = (text: string) => (text ? fg("dim", ` · ${text}`) : "");

  if (row.result && !row.isPartial) {
    const duration = row.result.durationMs;
    // Sub-100ms durations are noise, so instant tools show just their tick.
    const time = duration === undefined || duration < 100 ? "" : formatDuration(duration, true);
    if (!row.result.isError) return `${fg("success", "✓")} ${fg("muted", label(completed))}${sep(time)}`;
    const exitCode = resultText(row).match(/Command exited with code (\d+)\s*$/)?.[1];
    const exit = exitCode ? `exit ${exitCode}` : "";
    return `${fg("error", "✗")} ${fg("error", label(failed))}${sep(exit)}${sep(time)}`;
  }

  // Arguments still streaming (for example a long file write being generated).
  if (!row.executionStarted) return `${fg("dim", "○")} ${fg("dim", label(running))}`;

  keepTicking(row.ui);
  const started = startedAt.get(row) ?? Date.now();
  if (!startedAt.has(row)) startedAt.set(row, started);
  const frame = SPINNER[Math.floor(Date.now() / 80) % SPINNER.length];
  return `${fg("accent", frame)} ${fg("muted", label(running))}${sep(formatDuration(Date.now() - started, false))}`;
}

// ---- rendering ---------------------------------------------------------------

/** Leading blank line (when starting a group) and the "▾" header of an unfolded run. */
function prefixLines(row: Row, width: number): string[] {
  const lines: string[] = [];
  if (startsGroup(row)) {
    lines.push("");
    leadingBlank.add(row);
  } else {
    leadingBlank.delete(row);
  }
  const group = unfoldedGroup(row);
  if (group && group.members[0] === row) {
    headerAt.set(row, lines.length);
    const pad = " ".repeat(Math.max(0, row.outputPad ?? 1));
    lines.push(truncateToWidth(pad + summaryLine(group.members, lullTheme(), true), width));
  } else {
    headerAt.delete(row);
  }
  return lines;
}

function renderCompact(row: Row, width: number): string[] {
  const run = foldedRun(row);
  // A folded run renders once, from its first row; the rest take no space.
  if (run && run[0] !== row) return [];

  const theme = lullTheme();
  const pad = " ".repeat(Math.max(0, row.outputPad ?? 1));
  const lines = prefixLines(row, width);
  if (run) {
    lines.push(truncateToWidth(pad + summaryLine(run, theme), width));
    return lines;
  }
  lines.push(truncateToWidth(pad + statusLine(row, theme), width));
  if (row.result?.isError && !row.isPartial) {
    for (const line of errorExcerpt(row)) {
      lines.push(truncateToWidth(`${pad}  ${theme ? theme.fg("error", line) : line}`, width));
    }
  }
  // Images (for example a read of a PNG) stay visible, as in stock Pi.
  row.imageComponents.forEach((image, index) => {
    lines.push(...(row.imageSpacers[index]?.render(width) ?? []), ...image.render(width));
  });
  return lines;
}

type Render = (this: ToolExecutionComponent, width: number) => readonly string[];
type HandleMouse = (this: ToolExecutionComponent, event: TuiMouseEvent) => TuiMouseEventResult | undefined;
type MarkStarted = (this: ToolExecutionComponent) => void;
type AddChild = (this: Container, component: Component) => void;

export function installLullToolRows(): void {
  const proto = ToolExecutionComponent?.prototype;
  if (!proto || !Container?.prototype || typeof AssistantMessageComponent !== "function") {
    throw new Error("pi-lull requires ToolExecutionComponent, AssistantMessageComponent and Container");
  }

  wrapMethod<AddChild>(Container.prototype, "addChild", (original) =>
    function (this: Container, component: Component): void {
      if (isRow(component)) parentOf.set(component, this);
      original.call(this, component);
    },
  );

  wrapMethod<MarkStarted>(proto, "markExecutionStarted", (original) =>
    function (this: ToolExecutionComponent): void {
      if (!startedAt.has(this)) startedAt.set(this, Date.now());
      original.call(this);
    },
  );

  wrapMethod<Render>(proto, "render", (originalRender) =>
    function (this: ToolExecutionComponent, width: number): readonly string[] {
      if (!lullPresentationIsActive()) return originalRender.call(this, width);
      const row = this as unknown as Row;
      try {
        syncToolsExpanded();
        if (row.expanded) {
          // Stock row; the first row of an unfolded run keeps its "▾" header above it.
          const group = unfoldedGroup(row);
          if (!group || group.members[0] !== row) {
            headerAt.delete(row);
            stockOffset.delete(row);
            return originalRender.call(this, width);
          }
          const prefix = prefixLines(row, width);
          stockOffset.set(row, prefix.length);
          return [...prefix, ...originalRender.call(this, width)];
        }
        stockOffset.delete(row);
        return renderCompact(row, width);
      } catch {
        // Never break the transcript: fall back to the stock row.
        return originalRender.call(this, width);
      }
    },
  );

  // Fullscreen mode only (Pi's default): regular mode leaves the mouse to the terminal.
  // Typed as a plain component handler: Pi's dispatcher adds the `target` field to
  // a returned { handled: true }, exactly as for its own MouseRegion component.
  wrapMethod<HandleMouse>(proto, "handleMouse", (originalHandleMouse) =>
    function (this: ToolExecutionComponent, event: TuiMouseEvent): TuiMouseEventResult | undefined {
      if (!lullPresentationIsActive()) return originalHandleMouse.call(this, event);
      const row = this as unknown as Row;
      const isClick = event.type === "click" && event.button === "left";
      const group = unfoldedGroup(row);
      if (group && headerAt.get(row) === event.y) {
        if (!isClick) return undefined;
        refold(group);
        row.ui.requestRender();
        return { handled: true };
      }
      if (row.expanded) {
        // Stock handling first (links, and its own click-to-collapse once finished).
        const offset = stockOffset.get(row) ?? 0;
        if (event.y < offset) return undefined;
        const shifted = offset ? { ...event, y: event.y - offset, height: event.height - offset } : event;
        const result = originalHandleMouse.call(this, shifted);
        if (result) return result;
      } else if (event.y === 0 && leadingBlank.has(row)) {
        return undefined;
      }
      if (!isClick) return undefined;
      const run = row.expanded ? undefined : foldedRun(row);
      if (run) {
        const unfolded: Group = { members: run, generation };
        for (const member of run) groupOf.set(member, unfolded);
      } else row.setExpanded(!row.expanded);
      forgetLayout(row);
      row.ui.requestRender();
      return { handled: true };
    },
  );
}
