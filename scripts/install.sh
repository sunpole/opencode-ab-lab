#!/usr/bin/env sh
# Installs (or removes) the AB Lab server plugin for OpenCode V2
# into the current user's OpenCode config folder:
#   ${XDG_CONFIG_HOME:-$HOME/.config}/opencode/plugins/opencode-ab-lab
# OpenCode discovers plugin package folders in that directory automatically.
# No OpenCode CLI or npm is required.
#
# Usage:
#   sh scripts/install.sh
#   sh scripts/install.sh --uninstall
set -eu

PLUGIN_ID="opencode-ab-lab"
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
CFG_BASE="${XDG_CONFIG_HOME:-$HOME/.config}"
DEST="$CFG_BASE/opencode/plugins/$PLUGIN_ID"

if [ "${1:-}" = "--uninstall" ]; then
    if [ -d "$DEST" ]; then
        rm -rf "$DEST"
        echo "Removed $PLUGIN_ID from $DEST"
    else
        echo "$PLUGIN_ID is not installed in $DEST"
    fi
    exit 0
fi

if [ ! -f "$ROOT/package.json" ] || [ ! -f "$ROOT/src/index.ts" ]; then
    echo "package.json / src/index.ts were not found next to this script. Run the script from a repository checkout." >&2
    exit 1
fi

# Clean copy: remove the previous installed copy first so no stale files remain.
rm -rf "$DEST"
mkdir -p "$DEST"
cp -R "$ROOT/src" "$DEST/src"
if [ -d "$ROOT/gui" ]; then
    cp -R "$ROOT/gui" "$DEST/gui"
fi
if [ -d "$ROOT/examples" ]; then
    cp -R "$ROOT/examples" "$DEST/examples"
fi
for extra in package.json README.md CHANGELOG.md LICENSE CREDITS.md CONTRIBUTING.md; do
    if [ -f "$ROOT/$extra" ]; then
        cp "$ROOT/$extra" "$DEST/$extra"
    fi
done

echo "Installed AB Lab to $DEST"
echo "Next: open (or reload) OpenCode. The plugin is discovered automatically from the plugins folder."
echo "If you previously added it via 'opencode plugin add' or a path in plugins (opencode.jsonc), remove that entry to avoid loading the plugin twice."
echo "Check 'opencode plugin list' for 'u-ab-lab'. Remove with: sh scripts/install.sh --uninstall"
echo "If OpenCode was open while installing, it may need /reload or a restart of the background service to pick up the new folder."
