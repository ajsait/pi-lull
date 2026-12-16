# pi-lull

**A calm view for the [Pi](https://pi.dev) coding agent.** Your prompts and the
assistant's replies stay in front; tool calls shrink to one status line each,
successes fold away, failures stay readable, and thinking is hidden.

```text
 Run the tests and fix the failing one.

 I'll run the suite first.

 ✓ 3 tools completed · 2 commands, 1 read
 ✗ Command failed · exit 1
   FAILED tests/test_parser.py::test_empty_input
   AssertionError: expected [] but got None
 ✓ Edited src/parser.py
 ⠼ Running command · 12s
── ⠋ Working ─────────────────────────────────────────
```

Without pi-lull, the same turn shows every command, its full output, each diff
and the model's reasoning.

## Features

**A clean conversation**
- **Compact tool calls.** Every tool call (Pi's built-in tools, extension tools and
  MCP tools) becomes one status line: `✓ Read src/app.ts · 0.3s`. Commands,
  scripts, file contents and raw output are not shown.
- **Live progress.** Running tools show a spinner and elapsed time:
  `⠹ Running command · 12s`.
- **Readable failures.** Failed tools stay red with the exit code and the last three
  lines of the error: `✗ Command failed · exit 1`.
- **Folded successes.** Three or more consecutive successes collapse into one line:
  `✓ 14 tools completed · 6 commands, 5 reads, 3 edits`.
- **Calm parallel runs.** Parallel tools stack without blank lines, and a batch
  folds only once all of its tools have finished, so lines do not jump mid-run.
- **No thinking.** Model reasoning is hidden, whatever `hideThinkingBlock` is set
  to. `/lull thinking` brings it back while tool calls stay compact.
- **Works on history.** Resumed sessions get the same view.

**Details on demand**
- **Click a summary** to unfold it into status lines under a `▾` header; click the
  header to fold it again.
- **Click a status line** for Pi's full view of that call (command, output, diff);
  click again to collapse. Works on running tools too.
- **Ctrl+O** shows every tool call in full; turning it off regroups everything.
- **`/lull commands`** (optional) shows the program a Bash call runs:
  `Running git · 3s`, `pytest failed · exit 1`. Never its arguments.
- **`/lull off`** restores Pi's stock view instantly.

**Working scenes** (optional, off by default)
- **`/lull scene garden`**: a rake drags across the sand and every finished tool
  sets a stone behind it, green for a success and red for a failure, so the line
  ends up as a picture of the run (a very long run fills the garden).
  ```text
                     \
  ≈≈≈≈≈≈≈≈≈(●)≈≈≈≈≈≈≈(●)~~~~( ● )~ · · · ·             Working · 12s
  ```
- **`/lull scene cradle`**: a Newton's cradle swings beside the elapsed time and a
  tally of tools; the balls flash green or red as tools finish.
  ```text
   ╶─┬┬┬┬┬─╴
    ╱ ││││     Working · 12s
   ●  ●●●●     4 done · 1 failed
  ```
- **`/lull scene tree`**: a seed sprouts and branches out, then every finished tool
  adds a leaf (every fifth a blossom) and failures drop withered leaves. Leaves drift
  off in the wind between tools.
  ```text
     ♣♣♣♣\|/♣♣♣♣                          Working · 12s
    ✿♣♣✿\_|_/♣✿♣♣
  ________|_____,_______________♧___♧____________
  ```
- A scene replaces Pi's working row for the whole run and disappears when the run
  ends. **`/lull scene stock`** brings Pi's row back; so does `/lull off`.

**Safe by design**
- **Presentation only.** Tools run normally, the model sees every result, and
  session files, token usage, permissions, compaction and `/export` / `/share` are
  untouched. A test checks that the stored session is identical with Lull on and off.
- **Nothing important hidden.** Your messages, assistant replies, steering
  messages, approval dialogs and the footer stay as they are, and so does Pi's
  working row unless you pick a scene.
- **Fast.** About 1.5 ms per frame on a 1,000-call session, versus about 2 ms for
  stock Pi.
- **Reload-safe.** `/reload` and updates never stack patches.
- **Tested.** A rendering test kit drives the real Pi and checks the screen.

pi-lull is a display filter, **not** a redaction or privacy tool.

## Installation

**Requirements:** Pi 1.10.0 (the tested version; see [Compatibility](#compatibility)).
The optional test kit also needs `python3`.

**Install** (follows the `main` branch):

```sh
pi install git:github.com/ajsait/pi-lull
```

Then restart Pi or run `/reload`, and type **`/lull`** to turn it on. Lull starts
off, and your choice is remembered.

**Other ways to install:**

```sh
# Pin a release instead of following main
pi install git:github.com/ajsait/pi-lull@v0.2.0

# Try it for one session without installing
pi -e git:github.com/ajsait/pi-lull

# Install for the current project only (written to .pi/settings.json)
pi install -l git:github.com/ajsait/pi-lull

# From a local clone, for example to hack on it
git clone https://github.com/ajsait/pi-lull.git
pi install ./pi-lull
```

**Update:** `pi update --extensions`, then `/reload`. A pinned `@v0.2.0` install
stays on that release; install a newer tag to move.

**Uninstall:** `pi remove git:github.com/ajsait/pi-lull`, then restart Pi. Your
settings files (below) are left behind; delete them if you like.

**Coming from Pi Calm or pi-hush?** Remove them first. They patch the same parts
of Pi, and running two of them at once gives unpredictable results.

## Usage

| Command / action | Effect |
|---|---|
| `/lull` | Toggle Lull. |
| `/lull on` · `/lull off` | Turn it on or off explicitly. |
| `/lull thinking` | Toggle showing thinking while tool calls stay compact. |
| `/lull commands` | Toggle Bash program names (`Running git`). |
| `/lull scene garden` · `cradle` · `tree` | Show a working scene instead of Pi's working row. |
| `/lull scene stock` | Pi's own working row again (the default). |
| Click `✓ N tools completed` | Unfold into status lines. |
| Click the `▾` header | Fold back. |
| Click a status line | Full view of that tool call; click again to collapse. |
| Ctrl+O | Full view of every tool call; off again regroups. |

Clicks need Pi's fullscreen mode, the default (`tuiMode: "fullscreen"`). In regular
mode the terminal owns the mouse, so use Ctrl+O or `/lull off`.

Settings are stored as files under Pi's agent directory (`~/.pi/agent` by default,
or `PI_CODING_AGENT_DIR`): `lull`, `lull-thinking` and `lull-commands`, each
containing `on` or `off`, and `lull-scene`, containing `garden`, `cradle`, `tree`
or `stock`.

## Compatibility

Tested with **Pi 1.10.0**. Pi has no public API for this kind of view, so pi-lull
wraps a few of Pi's rendering methods (see [How it works](#how-it-works)), and a
new Pi release can break it. If a method disappears, pi-lull logs
`pi-lull: … adapter unavailable` and turns off only that part; Pi keeps working.
After upgrading Pi, run the [test kit](#development) to check.

## How it works

- `lib/tool-rows.ts` wraps `ToolExecutionComponent.render`, `handleMouse` and
  `markExecutionStarted`; `Container.addChild`, only to record each tool row's
  parent; and the TUI's `doRender`, only to count frames, so grouping is computed
  once per frame.
- `lib/thinking.ts` wraps `AssistantMessageComponent.updateContent` and drops
  thinking blocks from the copy it draws; the stored message is never changed.
- `lib/patch.ts` stores Pi's original methods once per process and wraps those on
  every load.
- `lib/working-row.ts` shows the working scenes (`lib/scenes/`) through Pi's public
  `setWidget()` and `setWorkingVisible()`; nothing is patched for them.

Pi still builds every row normally, so `/lull off` restores the stock view
instantly.

## Development

```sh
tests/run.sh                 # all scenarios, about 35 seconds
tests/run.sh live expand     # named scenarios
KEEP=1 tests/run.sh          # keep the captured screens
LULL_TEST_EXTENSIONS=~/.pi/agent/extensions tests/run.sh   # also load your extensions
```

The kit drives the real `pi` on your `PATH` in a pseudo-terminal with a scripted
local model (no network or credentials) and asserts on the rendered screen.
Scenarios: `live`, `expand`, `commands`, `edge`, `resume`, `presentation-only`,
`parallel`, `reload`, `scene-garden`, `scene-cradle`, `scene-tree`, `scene-edge`,
`scene-stock` and `perf`. The first run installs `pyte` into
`~/.cache/pi-lull-tests/`.

Contributions go through pull requests; see [CONTRIBUTING.md](CONTRIBUTING.md) for
the workflow and release checklist.

## Credits

pi-lull started from [Pi Calm](https://github.com/kunchenguid/dotfiles/tree/main/home/.pi/agent/extensions/calm)
by Kun Chen, itself adapted from the Firstmate project, and keeps its MIT license.
The compact status lines, folding, click handling, reload-safe patching and test
kit are new. The working scenes follow the widget pattern of Pi Calm's sailing boat.

## License

MIT. See [LICENSE](LICENSE).
