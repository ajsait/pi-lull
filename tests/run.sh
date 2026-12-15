#!/bin/sh
# pi-lull rendering tests. Drives the real `pi` on PATH against this extension
# directory with a scripted local model (no network, no credentials).
#
#   ./run.sh                 all scenarios (about 35 seconds, run in parallel)
#   ./run.sh live expand     named scenarios
#   KEEP=1 ./run.sh          keep the captured screens
#   LULL_TEST_EXTENSIONS=~/.pi/agent/extensions ./run.sh
#                            also load your other single-file extensions
#
# Copyright (c) 2026 Alvi Sait. MIT License - see LICENSE.
#
# Needs python3; the pyte terminal emulator is installed once into a cache virtualenv
# outside this directory (${XDG_CACHE_HOME:-~/.cache}/pi-lull-tests).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
venv=${XDG_CACHE_HOME:-$HOME/.cache}/pi-lull-tests/venv
if [ ! -x "$venv/bin/python" ] || ! "$venv/bin/python" -c 'import pyte' 2>/dev/null; then
  echo "setting up test virtualenv in $venv"
  python3 -m venv "$venv"
  "$venv/bin/pip" install --quiet --disable-pip-version-check pyte
fi
command -v pi >/dev/null || { echo "pi not found on PATH" >&2; exit 1; }
echo "pi $(pi --version 2>/dev/null) · extension $here/.."
exec "$venv/bin/python" -u -W ignore::DeprecationWarning "$here/lull_test.py" "$@"
