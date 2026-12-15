# Changelog

## [0.1.0] - 2026-12-15

First release, tested with Pi 1.10.0. Started from Kun Chen's Pi Calm, which no
longer hid anything on Pi 1.10.

- Every tool call (built-in, extension and MCP) becomes one status line with live
  elapsed time; failures stay red with the exit code and the last error lines.
- Three or more consecutive successes fold into one summary; parallel batches fold
  only once every tool has finished.
- Thinking is hidden regardless of `hideThinkingBlock`; `/lull thinking` shows it.
- Click a summary to unfold, the `▾` header to refold, a line for Pi's full view;
  Ctrl+O expands everything and turning it off regroups.
- `/lull`, `/lull on`, `/lull off`, `/lull thinking`, `/lull commands` (Bash
  program names, off by default).
- Presentation only: tool execution, results, model context, session files and
  exports are untouched.
- Reload-safe patching and a rendering test kit (`tests/run.sh`).
