#requires -Version 5.1
<#
.SYNOPSIS
Installs (or removes) the AB Lab server plugin for OpenCode V2 into the current user's OpenCode config folder.

.DESCRIPTION
Copies the whole plugin package into:
  $XDG_CONFIG_HOME/opencode/plugins/opencode-ab-lab   (or %USERPROFILE%\.config\opencode\plugins\opencode-ab-lab)
OpenCode discovers plugin package folders in that directory automatically. No OpenCode CLI or npm is required.

.PARAMETER Uninstall
Removes the installed plugin folder instead of installing it.

.EXAMPLE
./scripts/install.ps1
./scripts/install.ps1 -Uninstall
#>
[CmdletBinding()]
param(
    [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
$pluginId = 'opencode-ab-lab'
$root = Split-Path -Parent $PSScriptRoot
$configBase = if ($env:XDG_CONFIG_HOME) { $env:XDG_CONFIG_HOME } else { Join-Path $HOME '.config' }
$dest = Join-Path $configBase "opencode\plugins\$pluginId"

if ($Uninstall) {
    if (Test-Path -LiteralPath $dest) {
        Remove-Item -LiteralPath $dest -Recurse -Force
        Write-Host "Removed $pluginId from $dest"
    }
    else {
        Write-Host "$pluginId is not installed in $dest"
    }
    exit 0
}

if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json')) -or
    -not (Test-Path -LiteralPath (Join-Path $root 'src\index.ts'))) {
    throw "package.json / src\index.ts were not found next to this script. Run the script from a repository checkout."
}

# Clean copy: remove the previous installed copy first so no stale files remain.
if (Test-Path -LiteralPath $dest) {
    Remove-Item -LiteralPath $dest -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $dest | Out-Null

Copy-Item -LiteralPath (Join-Path $root 'src') -Destination (Join-Path $dest 'src') -Recurse -Force
if (Test-Path -LiteralPath (Join-Path $root 'gui')) {
    Copy-Item -LiteralPath (Join-Path $root 'gui') -Destination (Join-Path $dest 'gui') -Recurse -Force
}
if (Test-Path -LiteralPath (Join-Path $root 'examples')) {
    Copy-Item -LiteralPath (Join-Path $root 'examples') -Destination (Join-Path $dest 'examples') -Recurse -Force
}
foreach ($extra in @('package.json', 'README.md', 'CHANGELOG.md', 'LICENSE', 'CREDITS.md', 'CONTRIBUTING.md')) {
    $src = Join-Path $root $extra
    if (Test-Path -LiteralPath $src) {
        Copy-Item -LiteralPath $src -Destination (Join-Path $dest $extra) -Force
    }
}

Write-Host "Installed AB Lab to $dest"
Write-Host "Next: open (or reload) OpenCode. The plugin is discovered automatically from the plugins folder."
Write-Host "If you previously added it via 'opencode plugin add' or a path in plugins (opencode.jsonc), remove that entry to avoid loading the plugin twice."
Write-Host "Check 'opencode plugin list' for 'u-ab-lab'. Remove with: ./scripts/install.ps1 -Uninstall"
Write-Host "If OpenCode was open while installing, it may need /reload or a restart of the background service to pick up the new folder."
