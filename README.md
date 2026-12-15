# pi-lull

**A calm view for the [Pi](https://pi.dev) coding agent.** Your prompts and the
assistant's replies stay in front; tool calls shrink to one status line each,
successes fold away, failures stay readable, and thinking is hidden.

Presentation only: tools run normally, the model sees every result, and session
files and exports stay complete.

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

## Install

```sh
pi install git:github.com/ajsait/pi-lull
```

Then restart Pi or run `/reload`. Lull starts **off**; type `/lull` to turn it on.
Your choice is remembered.

Tested with **Pi 1.10.0**. Pi has no public API for this kind of view, so pi-lull
wraps a few of Pi's rendering methods (see [How it works](#how-it-works)); a new Pi
release can break it. If a method disappears, pi-lull logs
`pi-lull: … adapter unavailable` and turns off only that part.

## Use

| Command / action | Effect |
|---|---|
| `/lull` | Toggle Lull. |
| `/lull on` · `/lull off` | Turn it on or off explicitly. |
| `/lull thinking` | Show thinking while tool calls stay compact. |
| `/lull commands` | Show Bash program names: `Running git · 3s`, `pytest failed · exit 1`. Only the program name, never arguments. |
| Click `✓ N tools completed` | Unfold it into status lines under a `▾` header. |
| Click the `▾` header | Fold the run back. |
| Click a status line | Pi's full view of that tool call; click again to collapse. |
| Ctrl+O | Full view of every tool call; turning it off regroups unfolded runs. |

Clicks need Pi's fullscreen mode (the default). In regular mode the terminal owns
the mouse, so use Ctrl+O or `/lull off`.

Settings are files under Pi's agent directory (`~/.pi/agent` by default):
`lull`, `lull-thinking` and `lull-commands`, each containing `on` or `off`.

## What it changes

While on:

- **Tool calls** (built-in, extension and MCP tools, live and in history) become
  one line: `⠹ Running command · 12s`, `✓ Read src/app.ts · 0.3s`,
  `✗ Command failed · exit 1`, plus the last three lines of the error.
- **Three or more consecutive successes** fold into
  `✓ N tools completed · 2 commands, 1 read`. A parallel batch folds only once all
  of its tools have finished, so lines do not jump around mid-run.
- **Thinking** is hidden, whatever `hideThinkingBlock` is set to.
- Tool lines stack without blank lines, also across turns that show no text.

Unchanged: your messages, assistant replies, steering messages, approval dialogs,
Pi's working indicator, the footer, and `/export` and `/share` (always the full
transcript). Output of your own `!` commands is also left as is.

pi-lull is a display filter, **not** a redaction or privacy tool.

## How it works

- `lib/tool-rows.ts` wraps `ToolExecutionComponent.render`, `handleMouse` and
  `markExecutionStarted`; `Container.addChild`, only to record each tool row's
  parent; and the TUI's `doRender`, only to count frames, so grouping is computed
  once per frame (about 1.5 ms per frame on a 1,000-call session, versus about 2 ms
  for stock Pi).
- `lib/thinking.ts` wraps `AssistantMessageComponent.updateContent` and drops
  thinking blocks from the copy it draws.
- `lib/patch.ts` stores Pi's original methods once per process and wraps those on
  every load, so `/reload` and updates never stack wrappers.

Pi still builds every row normally, so `/lull off` restores the stock view
instantly. Avoid running pi-lull together with other extensions that hide tool rows
(such as Pi Calm or pi-hush); they patch the same methods.

## Development

```sh
tests/run.sh                 # all scenarios, about 35 seconds
tests/run.sh live expand     # named scenarios
KEEP=1 tests/run.sh          # keep the captured screens
LULL_TEST_EXTENSIONS=~/.pi/agent/extensions tests/run.sh   # also load your extensions
```

The kit drives the real `pi` on your `PATH` in a pseudo-terminal with a scripted
local model (no network or credentials) and asserts on the rendered screen.
Scenarios: `live`, `expand`, `commands`, `edge`, `resume`, `presentation-only`
(the stored session is identical with Lull on and off), `parallel`, `reload` and
`perf`. It needs `python3`; the first run installs `pyte` into
`~/.cache/pi-lull-tests/`. Run it after every Pi upgrade.

## Credits

pi-lull started from [Pi Calm](https://github.com/kunchenguid/dotfiles/tree/main/home/.pi/agent/extensions/calm)
by Kun Chen, itself adapted from the Firstmate project, and keeps its MIT license.
The compact status lines, folding, click handling, reload-safe patching and test
kit are new.

## License

MIT. See [LICENSE](LICENSE).
