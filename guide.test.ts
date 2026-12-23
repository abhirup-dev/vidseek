import { test, expect } from "bun:test";
import { overview, guidance } from "./guide";
import { schedule } from "./timeline";
const post = "https://x.com/i/status/123";
test("overview covers the entire timeline within budget", () => {
  for (const [duration, budget, target, count] of [
    [0.1, 25, 4, 1],
    [3, 25, 4, 12],
    [10, 25, 0.5, 5],
    [33.533, 25, 4, 25],
    [7200, 100, 5, 100],
    [86400, 100, 0.5, 100],
  ]) {
    const rate = overview(duration, budget, target),
      times = schedule(0, duration, rate, budget);
    expect(times.length).toBe(count);
    expect(times[0]).toBe(0);
    expect(times.at(-1)).toBeCloseTo((count - 1) / rate);
    expect(rate).toBeLessThanOrEqual(target);
  }
});
test("short and long recommendations retain session and backend", () => {
  expect(
    guidance(post, { session: "abc", backend: "browser" }, 60, "firefox").next,
  ).toContain("get all --session abc");
  const long = guidance(
    post,
    { session: "abc", browser: "firefox" },
    120,
    "firefox",
  );
  expect(long.next).toContain("--from 60 --for 10");
  expect(long.browse).toContain("mark:focus");
  expect(long.next).toContain("--browser firefox");
});
test("offline discovery and invalid flag combinations", () => {
  const run = (...args: string[]) =>
    Bun.spawnSync([import.meta.dir + "/vidseek", ...args]);
  const inv = JSON.parse(run("--backends", "--jsonl").stdout.toString());
  expect(inv.backends.map((r: any) => r.engine)).toEqual([
    "ffmpeg",
    "firefox",
    "chromium",
    "webkit",
  ]);
  expect(run("--help").stdout.toString()).toContain("sample");
  for (const flags of [
    ["--budget", "101"],
    ["--budget", "0"],
    ["--fps", "0"],
    ["--backend", "yt-dlp", "--browser", "firefox"],
  ])
    expect(run("sample", post, ...flags).exitCode).toBe(2);
});
