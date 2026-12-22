#!/usr/bin/env node
// ab-lab-mcp — MCP stdio server exposing AB Lab RPC methods as MCP tools.
import { runMcpStdio } from "./lib/mcp.mjs"

runMcpStdio().catch((e) => {
  process.stderr.write(String((e && e.stack) || e) + "\n")
  process.exitCode = 1
})
