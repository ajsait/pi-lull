"""pi-lull rendering tests: drive the real `pi` in a pseudo-terminal, render it
through the pyte terminal emulator and assert on what a user would see.

Copyright (c) 2026 Alvi Sait. MIT License - see LICENSE.

Run through ./run.sh (creates the pyte virtualenv). Each scenario gets its own
disposable agent directory, project and sessions, uses the scripted local model
in provider.ts (no network, no credentials) and runs in parallel.

    ./run.sh                    all scenarios
    ./run.sh live expand        named scenarios
    KEEP=1 ./run.sh             keep screens under the printed temp directory
"""
import json, os, pty, re, select, shutil, signal, struct, sys, tempfile, time
import fcntl, termios
from concurrent.futures import ThreadPoolExecutor

import pyte

HERE = os.path.dirname(os.path.abspath(__file__))
EXTENSION = os.path.dirname(HERE)
# Optional compatibility check: also load the single-file extensions in this
# directory, for example LULL_TEST_EXTENSIONS=~/.pi/agent/extensions.
USER_EXTENSIONS = os.path.expanduser(os.environ.get("LULL_TEST_EXTENSIONS", ""))
OUT_ROOT = tempfile.mkdtemp(prefix="pi-lull-tests-")
SPINNER = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"


class Failure(Exception):
    pass


class Pi:
    def __init__(self, name, lull="on", commands="off", scene=None, settings=None, cols=110, rows=60, root=None, extra=(), script=""):
        self.name, self.cols, self.rows = name, cols, rows
        self.root = root or os.path.join(OUT_ROOT, name)
        self.agent, self.project = f"{self.root}/agent", f"{self.root}/project"
        if root is None:
            os.makedirs(f"{self.agent}/extensions")
            os.makedirs(self.project)
            shutil.copytree(EXTENSION, f"{self.agent}/extensions/lull",
                            ignore=shutil.ignore_patterns("tests", ".git", "node_modules", "*.md"))
            for entry in os.listdir(USER_EXTENSIONS) if USER_EXTENSIONS else []:
                if entry.endswith((".ts", ".js")):
                    shutil.copy(os.path.join(USER_EXTENSIONS, entry), f"{self.agent}/extensions/")
            base = {"hideThinkingBlock": False, "radiusIntroShown": True, "lastChangelogVersion": "99"}
            base.update(settings or {})
            json.dump(base, open(f"{self.agent}/settings.json", "w"))
            open(f"{self.agent}/lull", "w").write(lull + "\n")
            open(f"{self.agent}/lull-commands", "w").write(commands + "\n")
            if scene:
                open(f"{self.agent}/lull-scene", "w").write(scene + "\n")
            open(f"{self.project}/notes.txt", "w").write("line one\nSECRET_FILE_CONTENT\nline three\n")
            open(f"{self.project}/draft.txt", "w").write("line one\nSECRET_FILE_CONTENT\nline three\n")
        self.screen = pyte.Screen(cols, rows)
        self.stream = pyte.ByteStream(self.screen)
        env = dict(os.environ, PI_CODING_AGENT_DIR=self.agent, PI_OFFLINE="1", TERM="xterm-256color",
                   LULL_MARKERS=f"{self.root}/markers.txt", LULL_PERF=f"{self.root}/perf.json", LULL_SCRIPT=script)
        for key in ("PI_CODING_AGENT", "PI_SESSION_FILE", "PI_SESSION_ID"):
            env.pop(key, None)
        self.closed = False
        self.in_frame = False
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            os.chdir(self.project)
            os.execvpe("pi", ["pi", "--approve", "--no-context-files", "--no-skills", "--no-prompt-templates",
                              "--no-mcp", "--session-dir", f"{self.root}/sessions",
                              "-e", f"{HERE}/provider.ts", *extra], env)
        fcntl.ioctl(self.fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
        try:
            self.wait_for("(auto)", 30, "Pi did not start (no footer)")  # footer context meter
            self.pump(1)
        except BaseException:
            self.close()
            raise

    # -- terminal plumbing --
    def pump(self, seconds):
        if self.closed:
            raise Failure("terminal already closed")
        self._drain(seconds)

    def _drain(self, seconds):
        """Read for `seconds`, then finish the frame in progress.

        Pi wraps each frame in synchronized output (CSI ?2026h ... ?2026l), so a real
        terminal shows whole frames. pyte ignores those markers, so without this a
        snapshot could catch half a frame, e.g. a line whose end is not written yet.
        """
        end = time.time() + seconds
        frame_deadline = end + 1.0
        while time.time() < end or (self.in_frame and time.time() < frame_deadline):
            ready, _, _ = select.select([self.fd], [], [], 0.05)
            if ready:
                try:
                    data = os.read(self.fd, 65536)
                except OSError:
                    return
                if b"\x1b[6n" in data:
                    os.write(self.fd, b"\x1b[1;1R")
                begin, finish = data.rfind(b"\x1b[?2026h"), data.rfind(b"\x1b[?2026l")
                if begin != -1 or finish != -1:
                    self.in_frame = begin > finish
                self.stream.feed(data)

    def send(self, text, enter=False, settle=0.4):
        os.write(self.fd, text.encode())
        self.pump(0.2)
        if enter:
            os.write(self.fd, b"\r")
        self.pump(settle)

    def lines(self):
        return ["".join(self.screen.buffer[y][x].data for x in range(self.cols)).rstrip() for y in range(self.rows)]

    def text(self):
        return "\n".join(self.lines())

    def italic_cells(self):
        return sum(1 for y in range(self.rows) for x in range(self.cols)
                   if self.screen.buffer[y][x].italics and self.screen.buffer[y][x].data.strip())

    def wait_for(self, needle, timeout=25, message=None):
        end = time.time() + timeout
        while time.time() < end:
            self.pump(0.2)
            if needle in self.text():
                return
        raise Failure(message or f"timed out waiting for {needle!r}")

    def click(self, needle):
        for y, line in enumerate(self.lines()):
            if needle in line:
                x = line.index(needle) + 2
                os.write(self.fd, f"\x1b[<0;{x};{y + 1}M".encode())
                self.pump(0.05)
                os.write(self.fd, f"\x1b[<0;{x};{y + 1}m".encode())
                self.pump(1.0)
                return
        raise Failure(f"cannot click, not on screen: {needle!r}")

    def snap(self, label):
        path = f"{OUT_ROOT}/{self.name}.{label}.txt"
        open(path, "w").write(self.text())
        return self.text()

    def close(self):
        """Stop Pi: SIGTERM, then SIGKILL if it has not exited within 3 seconds.

        Runs once. Scenarios run in parallel, so a second close could signal a
        reused process id or close a reused descriptor of another scenario.
        """
        if self.closed:
            return
        self.closed = True
        for sig in (signal.SIGTERM, signal.SIGKILL):
            try:
                os.kill(self.pid, sig)
            except ProcessLookupError:
                break
            end = time.time() + 3
            while time.time() < end:
                self._drain(0.1)  # keep draining output so Pi is never blocked writing
                try:
                    if os.waitpid(self.pid, os.WNOHANG)[0]:
                        break
                except ChildProcessError:
                    break
            else:
                continue
            break
        try:
            os.close(self.fd)
        except OSError:
            pass


def expect(condition, message, screen=""):
    if not condition:
        raise Failure(message + ("\n--- screen ---\n" + screen if screen else ""))


def present(screen, *needles):
    for needle in needles:
        expect(needle in screen, f"missing {needle!r}", screen)


def absent(screen, *needles):
    for needle in needles:
        expect(needle not in screen, f"should be hidden: {needle!r}", screen)


RAW = ("RAW_BASH_OUTPUT_LINE", "RAW_SLEEP_DONE", "RAW_CUSTOM_ARG", "RAW_CUSTOM_RESULT", "RAW_WRITE_CONTENT",
       "RAW_GUARDED_ARG", "RAW_GUARDED_RESULT", "SECRET_FILE_CONTENT", "$ echo", "$ sleep")
THINKING = ("SECRET_THINKING_ALPHA", "SECRET_THINKING_BETA")


def run_script(pi, approve=True):
    """Run the scripted conversation to the end, answering the approval prompt."""
    pi.send("/go", enter=True)
    pi.wait_for("APPROVAL_REQUEST_VISIBLE", 40)
    pi.pump(0.5)
    approval = pi.text()
    pi.send("\r" if approve else "\x1b")
    pi.wait_for("VISIBLE_FINAL_ANSWER", 30)
    pi.pump(1.0)
    return approval


# ---------------------------------------------------------------- scenarios --

def scenario_live(pi):
    pi.send("/go", enter=True)
    pi.wait_for("Running command", 20)
    pi.pump(1.5)
    running = pi.snap("running")
    present(running, "VISIBLE_USER_PROMPT", "VISIBLE_ASSISTANT_ONE", "Running command · ", "✗ Command failed · exit 3",
            "FAIL_REASON_VISIBLE", "Working")
    absent(running, *RAW, *THINKING)
    expect(any(ch in running for ch in SPINNER), "no spinner on running rows", running)
    expect(pi.italic_cells() == 0, "italic (thinking) text visible", running)
    pi.wait_for("APPROVAL_REQUEST_VISIBLE", 30)
    pi.pump(0.5)
    present(pi.snap("approval"), "Allow guarded tool?")
    pi.send("\r")
    pi.wait_for("VISIBLE_FINAL_ANSWER", 30)
    pi.pump(1.0)
    done = pi.snap("done")
    absent(done, *RAW, *THINKING, "Running")
    # Across invisible (thinking-only) turns: bash, read, bash fold; ✗ breaks; edit, custom, write, guarded fold.
    present(done, "✓ 3 tools completed · 2 commands, 1 read", "✗ Command failed · exit 3",
            "✓ 4 tools completed", "1 edit", "1 write")
    expect(not re.search(r"tools completed[^\n]*\n\s*\n\s*✗", done), "blank line inside a tool group", done)
    pi.send("/lull", enter=True, settle=1.5)
    off = pi.snap("off")
    present(off, "RAW_GUARDED_RESULT", "guarded")
    absent(off, "tools completed")
    pi.send("/lull", enter=True, settle=1.5)
    again = pi.snap("on-again")
    present(again, "✓ 3 tools completed", "✓ 4 tools completed")
    absent(again, *RAW)
    # No footer indicator: Lull adds no status line of its own.
    expect("lull" not in [line.strip() for line in pi.lines()], "Lull footer status shown", again)
    # Explicit on/off are idempotent.
    for _ in range(2):
        pi.send("/lull off", enter=True, settle=1.2)
        present(pi.snap("explicit-off"), "RAW_GUARDED_RESULT")
    pi.send("/lull on", enter=True, settle=1.2)
    on = pi.snap("explicit-on")
    present(on, "✓ 4 tools completed")
    absent(on, *RAW)


def scenario_expand(pi):
    pi.send("/go", enter=True)
    pi.wait_for("Running command", 20)
    pi.pump(0.5)
    pi.click("Running command")
    pi.pump(1.0)
    present(pi.snap("click-running"), "$ sleep 4; echo RAW_SLEEP_DONE")
    pi.wait_for("APPROVAL_REQUEST_VISIBLE", 30)
    pi.send("\r")
    pi.wait_for("VISIBLE_FINAL_ANSWER", 30)
    pi.pump(1.0)
    pi.click("$ sleep 4")  # collapse the row expanded while running
    pi.pump(0.5)
    folded = pi.snap("folded")
    present(folded, "✓ 3 tools completed", "✓ 4 tools completed")
    pi.click("✓ 4 tools completed")
    unfolded = pi.snap("unfolded")
    present(unfolded, "▾ 4 tools completed", "✓ Edited draft.txt", "✓ Slow custom completed · 3.0s",
            "✓ Wrote out.txt", "✓ Guarded completed")
    absent(unfolded, "✓ 4 tools completed", "RAW_WRITE_CONTENT")
    pi.click("▾ 4 tools completed")  # header folds the run back
    refolded = pi.snap("refolded")
    present(refolded, "✓ 4 tools completed")
    absent(refolded, "▾", "Edited draft.txt")
    pi.click("✓ 4 tools completed")
    # First row of the run expanded to stock form: header stays above it and still folds.
    pi.click("✓ Edited draft.txt")
    head_expanded = pi.snap("head-expanded")
    present(head_expanded, "▾ 4 tools completed", "+2 EDITED_CONTENT")
    pi.click("+2 EDITED_CONTENT")  # click inside the stock row collapses it (offset mapping)
    present(pi.snap("head-collapsed"), "▾ 4 tools completed", "✓ Edited draft.txt")
    pi.click("✓ Edited draft.txt")
    pi.click("▾ 4 tools completed")
    folded_again = pi.snap("head-refolded")
    present(folded_again, "✓ 4 tools completed")
    absent(folded_again, "EDITED_CONTENT", "▾")
    pi.click("✓ 4 tools completed")
    pi.click("Wrote out.txt")
    present(pi.snap("row-expanded"), "RAW_WRITE_CONTENT")
    pi.click("write out.txt")
    absent(pi.snap("row-collapsed"), "RAW_WRITE_CONTENT")
    pi.send("\x0f", settle=1.5)  # ctrl+o
    present(pi.snap("ctrl-o"), "RAW_GUARDED_RESULT", "RAW_CUSTOM_RESULT")
    pi.send("\x0f", settle=1.5)
    collapsed = pi.snap("ctrl-o-off")
    # Turning Ctrl+O off regroups the run unfolded above.
    present(collapsed, "✓ 3 tools completed", "✓ 4 tools completed")
    absent(collapsed, *RAW, "▾", "Edited draft.txt")


def scenario_commands(pi):
    run_script(pi)
    pi.click("3 tools completed")
    shown = pi.snap("program-names")
    present(shown, "✓ echo completed", "✓ sleep completed · 4.0s", "✗ echo failed · exit 3")
    absent(shown, "RAW_BASH_OUTPUT_LINE", "$ echo", "printf")
    pi.send("/lull commands", enter=True, settle=1.5)
    present(pi.snap("program-names-off"), "✓ Command completed")
    # /lull thinking: thinking visible, tool calls still compact.
    pi.send("/lull thinking", enter=True, settle=1.5)
    shown = pi.snap("thinking-on")
    expect(pi.italic_cells() > 0, "thinking not shown after /lull thinking", shown)
    present(shown, "✓ Command completed")
    absent(shown, *RAW)
    pi.send("/lull thinking", enter=True, settle=1.5)
    hidden = pi.snap("thinking-off")
    expect(pi.italic_cells() == 0, "thinking still shown after second /lull thinking", hidden)


def scenario_edge(pi):
    # Narrow terminal, steering while tools run, Esc abort, hideThinkingBlock=true.
    pi.send("/go", enter=True)
    pi.wait_for("Running command", 20)
    pi.send("STEER_VISIBLE where are we", enter=True)
    pi.pump(1.0)
    steer = pi.snap("steer")
    present(steer, "STEER_VISIBLE")
    absent(steer, *RAW, *THINKING)
    pi.send("\x1b", settle=2.5)
    aborted = pi.snap("aborted")
    present(aborted, "✗ Command failed", "aborted")
    for line in pi.lines():
        expect(len(line) <= pi.cols, f"line wider than terminal: {line!r}", aborted)


def scenario_resume(pi):
    run_script(pi)
    pi.close()
    again = Pi(pi.name, root=pi.root, extra=("--continue",))
    try:
        again.pump(1.5)
        history = again.snap("history")
        present(history, "VISIBLE_FINAL_ANSWER", "✓ 3 tools completed", "✗ Command failed · exit 3")
        absent(history, *RAW, *THINKING)
        again.send("/lull", enter=True, settle=1.5)
        off = again.snap("history-off")
        expect(again.italic_cells() > 0, "thinking not restored when Lull is off", off)
        again.send("/lull", enter=True, settle=1.0)
        again.send("/new", enter=True, settle=2.0)
        fresh = again.snap("new-session")
        present(fresh, "New session started")
        absent(fresh, "VISIBLE_FINAL_ANSWER")
    finally:
        again.close()


def normalised_session(root):
    path = next(os.path.join(d, f) for d, _, fs in os.walk(f"{root}/sessions") for f in fs if f.endswith(".jsonl"))
    out = []
    for line in open(path):
        text = json.dumps(json.loads(line), sort_keys=True)
        text = re.sub(r'"(timestamp|id|parentId|durationMs|cwd|sessionFile|path)": ?("[^"]*"|\d+(\.\d+)?)', r'"\1":X', text)
        out.append(re.sub(r"\d{4}-\d\d-\d\dT[\d:.]+Z", "T", text))
    return out


def scenario_presentation_only(pi):
    """The stored session (what the model sees next turn) is identical with Lull on and off."""
    run_script(pi)
    off = Pi(pi.name + "-off", lull="off")
    try:
        run_script(off)
    finally:
        off.close()
    on_session, off_session = normalised_session(pi.root), normalised_session(off.root)
    expect(len(on_session) > 10, "session too short to compare")
    if on_session != off_session:
        import difflib
        diff = "\n".join(list(difflib.unified_diff(off_session, on_session, "lull-off", "lull-on", lineterm="", n=0))[:12])
        raise Failure("session data differs between Lull on and off\n" + diff[:3000])


def scenario_parallel(pi):
    """Finished siblings do not fold while one tool of the same batch still runs."""
    pi.send("/go", enter=True)
    pi.wait_for("Running command", 20)
    pi.pump(1.0)
    running = pi.snap("running")
    expect(running.count("✓ Read notes.txt") == 2, "finished reads not shown individually", running)
    present(running, "✓ Command completed", "Running command · ")
    absent(running, "tools completed", "RAW_QUICK")
    pi.wait_for("VISIBLE_FINAL_ANSWER", 20)
    pi.pump(1.0)
    done = pi.snap("done")
    present(done, "✓ 4 tools completed · 2 reads, 2 commands")
    absent(done, "RAW_PARALLEL_DONE", "RAW_QUICK", "Running")


def scenario_reload(pi):
    """Repeated /reload re-wraps Pi's originals: no stacked wrappers, every control still works."""
    run_script(pi)
    for _ in range(2):
        pi.send("/reload", enter=True, settle=3.0)
    reloaded = pi.snap("reloaded")
    present(reloaded, "✓ 3 tools completed", "✓ 4 tools completed")
    absent(reloaded, *RAW, *THINKING)
    expect("pi-lull:" not in reloaded, "adapter diagnostic after reload", reloaded)
    pi.click("✓ 4 tools completed")  # a doubled click handler would unfold and refold at once
    present(pi.snap("unfold-after-reload"), "▾ 4 tools completed", "✓ Wrote out.txt")
    pi.send("/lull off", enter=True, settle=1.5)
    off = pi.snap("off-after-reload")
    present(off, "RAW_GUARDED_RESULT")
    absent(off, "tools completed")


STOCK_WORKING_ROW = re.compile(f"[{SPINNER}] Working")


def scene_run_ends(pi, running):
    """Pi's own working row stays hidden while a scene shows; both are gone once the run ends."""
    expect(not STOCK_WORKING_ROW.search(running), "Pi's working row shown alongside the scene", running)
    absent(running, *RAW, *THINKING)
    pi.wait_for("APPROVAL_REQUEST_VISIBLE", 40)
    pi.send("\r")
    pi.wait_for("VISIBLE_FINAL_ANSWER", 30)
    pi.pump(1.0)
    done = pi.snap("done")
    absent(done, "Working · ")
    expect(not STOCK_WORKING_ROW.search(done), "working row left after the run", done)
    return done


def scenario_scene_garden(pi):
    pi.send("/go", enter=True)
    pi.wait_for("Running command", 20)
    pi.wait_for("(●)", 10)  # the first finished tool's stone, once its ripple settles
    pi.wait_for("ш", 5)  # the rake lifts while it crosses a stone, so wait for its tines
    running = pi.snap("running")
    present(running, "Working · ", "≈")
    # /lull off mid-run brings Pi's row back at once; /lull on brings the scene back.
    pi.send("/lull off", enter=True, settle=1.5)
    off = pi.snap("off-mid-run")
    absent(off, "ш", "Working · ")
    expect(STOCK_WORKING_ROW.search(off), "Pi's working row not back after /lull off", off)
    pi.send("/lull on", enter=True, settle=1.5)
    running = pi.snap("on-mid-run")
    present(running, "Working · ", "≈")
    done = scene_run_ends(pi, running)
    absent(done, "ш")


def scenario_scene_cradle(pi):
    pi.send("/go", enter=True)
    pi.wait_for("· 1 failed", 25)  # the tally counts the failing command
    running = pi.snap("running")
    present(running, "╶─┬┬┬┬┬─╴", "Working · ", "done · 1 failed")
    done = scene_run_ends(pi, running)
    absent(done, "╶─┬┬┬┬┬─╴")
    # The choice is saved; an unknown scene changes nothing.
    scene_file = f"{pi.agent}/lull-scene"
    pi.send("/lull scene tree", enter=True, settle=1.0)
    expect(open(scene_file).read() == "tree\n", "scene choice not saved", pi.snap("saved"))
    pi.send("/lull scene bogus", enter=True, settle=1.0)
    present(pi.snap("unknown"), "Current: tree")
    expect(open(scene_file).read() == "tree\n", "unknown scene overwrote the choice")
    pi.send("/lull scene stock", enter=True, settle=1.0)
    expect(open(scene_file).read() == "stock\n", "stock not saved")


def scenario_scene_tree(pi):
    pi.send("/go", enter=True)
    pi.wait_for("Running command", 20)
    # Fully grown after 9 s, with leaves from the tools finished so far.
    pi.wait_for("\\_|_/", 15)
    running = pi.snap("running")
    present(running, "Working · ", "♣")
    scene_run_ends(pi, running)


def scenario_scene_edge(pi):
    """Narrow terminal: every scene fits; Esc abort removes the scene."""
    pi.send("/go", enter=True)
    pi.wait_for("Running command", 20)
    for scene in ("garden", "cradle", "tree"):
        pi.send(f"/lull scene {scene}", enter=True, settle=1.2)
        screen = pi.snap(f"narrow-{scene}")
        present(screen, "Working · ")
        for line in pi.lines():
            expect(len(line) <= pi.cols, f"{scene}: line wider than terminal: {line!r}", screen)
    pi.send("\x1b", settle=2.5)
    aborted = pi.snap("aborted")
    present(aborted, "aborted")
    absent(aborted, "Working · ", "\\_|_/")


def scenario_scene_stock(pi):
    """With the stock scene, Lull never re-shows a working row another extension hid."""
    pi.send("/lull off", enter=True, settle=1.0)
    pi.send("/lull on", enter=True, settle=1.0)
    pi.send("/go", enter=True)
    pi.wait_for("Running command", 20)
    pi.pump(1.0)
    running = pi.snap("running")
    expect(not STOCK_WORKING_ROW.search(running), "Lull re-showed a working row another extension hid", running)


def write_long_session(root, project, turns=400, calls=(2, 3, 3)):
    """A long history: thinking-only turns of successful bash calls, i.e. one huge foldable run."""
    os.makedirs(f"{root}/sessions", exist_ok=True)
    path = f"{root}/sessions/long.jsonl"
    stamp = "2026-01-01T00:00:00.000Z"
    usage = {"input": 1, "output": 1, "cacheRead": 0, "cacheWrite": 0, "totalTokens": 2,
             "cost": {"input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0, "total": 0}}
    entries = [{"type": "session", "version": 3, "id": "01a27000-0000-7000-8000-000000000000", "timestamp": stamp, "cwd": project},
               {"type": "model_change", "id": "m0000000", "parentId": None, "timestamp": stamp, "provider": "lull-test", "modelId": "scripted"}]
    def add(message):
        entries.append({"type": "message", "id": f"{len(entries):08x}", "parentId": entries[-1]["id"], "timestamp": stamp, "message": message})
    add({"role": "user", "content": [{"type": "text", "text": "LONG_SESSION_PROMPT"}], "timestamp": 1})
    total = 0
    for turn in range(turns):
        ids = [f"c{turn}_{i}" for i in range(calls[turn % len(calls)])]
        add({"role": "assistant", "content": [{"type": "thinking", "thinking": "hidden"}] +
             [{"type": "toolCall", "id": i, "name": "bash", "arguments": {"command": f"echo {i}"}} for i in ids],
             "api": "openai-completions", "provider": "lull-test", "model": "scripted", "usage": usage,
             "stopReason": "toolUse", "timestamp": 1})
        for i in ids:
            add({"role": "toolResult", "toolCallId": i, "toolName": "bash", "content": [{"type": "text", "text": i}],
                 "isError": False, "durationMs": 120, "timestamp": 1})
        total += len(ids)
    add({"role": "assistant", "content": [{"type": "text", "text": "LONG_SESSION_END"}], "api": "openai-completions",
         "provider": "lull-test", "model": "scripted", "usage": usage, "stopReason": "stop", "timestamp": 1})
    with open(path, "w") as f:
        f.write("\n".join(json.dumps(e) for e in entries) + "\n")
    return path, total


def keystroke_frames(root, lull, session):
    """Open the long session and time 30 keystroke frames (each re-renders the whole transcript)."""
    pi = Pi(f"perf-{lull}", lull=lull, root=None, extra=("--session", session, "-e", f"{HERE}/perf_probe.ts"))
    try:
        pi.wait_for("LONG_SESSION_END", 30)
        pi.pump(1.5)
        pi.send("/perf-reset", enter=True)
        for ch in "the quick brown fox jumps over":
            pi.send(ch, settle=0.05)
        pi.pump(0.5)
        pi.send("\x15", settle=0.3)  # clear the editor line
        pi.send("/perf-dump", enter=True, settle=0.8)
        return json.load(open(f"{pi.root}/perf.json")), pi.text()
    finally:
        pi.close()


def scenario_perf(pi):
    pi.close()
    session, calls = write_long_session(pi.root, pi.project)
    on, screen = keystroke_frames(pi.root, "on", session)
    off, _ = keystroke_frames(pi.root, "off", session)
    print(f"perf: {calls} tool calls · lull p50 {on['p50']:.1f}ms p95 {on['p95']:.1f}ms max {on['max']:.1f}ms"
          f" · stock p50 {off['p50']:.1f}ms p95 {off['p95']:.1f}ms", flush=True)
    present(screen, f"✓ {calls} tools completed")
    expect(on["n"] >= 20, f"too few frames measured: {on}")
    # Lull must not make typing slower than stock Pi beyond a small constant.
    expect(on["p95"] <= off["p95"] * 1.5 + 5, f"Lull frames too slow: lull {on} vs stock {off}")


SCENARIOS = {
    "live": (scenario_live, {}),
    "expand": (scenario_expand, {}),
    "commands": (scenario_commands, {"commands": "on"}),
    "edge": (scenario_edge, {"cols": 48, "rows": 40, "settings": {"hideThinkingBlock": True}}),
    "resume": (scenario_resume, {}),
    "presentation-only": (scenario_presentation_only, {}),
    "parallel": (scenario_parallel, {"script": "parallel"}),
    "reload": (scenario_reload, {}),
    "scene-garden": (scenario_scene_garden, {"scene": "garden"}),
    "scene-cradle": (scenario_scene_cradle, {"scene": "cradle"}),
    "scene-tree": (scenario_scene_tree, {"scene": "tree"}),
    "scene-edge": (scenario_scene_edge, {"scene": "garden", "cols": 48, "rows": 40}),
    "scene-stock": (scenario_scene_stock, {"extra": ("-e", f"{HERE}/hide_working.ts")}),
    "perf": (scenario_perf, {}),
}


def run(name):
    started = time.time()
    func, options = SCENARIOS[name]
    pi = None
    try:
        pi = Pi(name, **options)
        func(pi)
        return name, None, time.time() - started
    except Exception as error:  # noqa: BLE001 - report every failure kind
        return name, f"{type(error).__name__}: {error}", time.time() - started
    finally:
        if pi:
            pi.close()


def main(names):
    names = names or list(SCENARIOS)
    unknown = [n for n in names if n not in SCENARIOS]
    if unknown:
        sys.exit(f"unknown scenario(s): {', '.join(unknown)}; known: {', '.join(SCENARIOS)}")
    started = time.time()
    with ThreadPoolExecutor(max_workers=len(names)) as pool:
        results = list(pool.map(run, names))
    failed = 0
    for name, error, seconds in results:
        print(f"{'PASS' if not error else 'FAIL'}  {name}  ({seconds:.0f}s)", flush=True)
        if error:
            failed += 1
            print("      " + error.replace("\n", "\n      "))
    print(f"\n{len(results) - failed} passed, {failed} failed in {time.time() - started:.0f}s")
    if os.environ.get("KEEP") or failed:
        print(f"screens: {OUT_ROOT}")
    else:
        shutil.rmtree(OUT_ROOT, ignore_errors=True)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main(sys.argv[1:])
