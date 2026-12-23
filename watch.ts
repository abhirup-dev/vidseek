#!/usr/bin/env bun
// vidseek --help | macOS or Linux, Bun 1.5 | 2026-12-24
if (Bun.argv.length === 3 && ["-v", "-V", "--version"].includes(Bun.argv[2]))
  console.log("1.3.0");
else await (await import("./cli")).main(Bun.argv.slice(2));
