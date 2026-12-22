#!/usr/bin/env node
// ab-lab — CLI for the AB Lab OpenCode plugin (calls the local OpenCode server RPC).
import { runCli } from "./lib/cli.mjs"

runCli(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code
  })
  .catch((e) => {
    process.stderr.write("Ошибка: " + ((e && e.message) || e) + "\n")
    process.exitCode = 1
  })
