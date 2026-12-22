// Package metadata helpers for the CLI/MCP entrypoints (no dependencies).
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))

export function readVersion() {
  try {
    const pkg = JSON.parse(readFileSync(path.join(HERE, "..", "..", "package.json"), "utf8"))
    return typeof pkg.version === "string" ? pkg.version : "0.0.0"
  } catch {
    return "0.0.0"
  }
}

/** Absolute path to the MCP stdio entrypoint shipped in this package. */
export function mcpEntryPath() {
  return path.join(HERE, "..", "ab-lab-mcp.mjs")
}
