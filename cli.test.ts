// Offline AXI and URL regression tests. bun test | 2026-12-24
import { expect, test } from "bun:test";
import { embed } from "./posts";
const bin = import.meta.dir + "/vidseek";
function cli(...args: string[]) {
  const p = Bun.spawnSync([bin, ...args]);
  return {
    code: p.exitCode,
    stdout: p.stdout.toString(),
    stderr: p.stderr.toString(),
  };
}
test("version aliases skip command graph", () => {
  for (const v of ["-v", "-V", "--version"])
    expect(cli(v)).toEqual({ code: 0, stdout: "1.3.0\n", stderr: "" });
});
test("version path stays close to local runtime startup", () => {
  const median = (args: string[]) =>
    Array.from({ length: 5 }, () => {
      const start = performance.now();
      Bun.spawnSync(args);
      return performance.now() - start;
    }).sort((a, b) => a - b)[2];
  const floor = median(["node", "-e", "console.log(1)"]);
  expect(median([bin, "-v"])).toBeLessThan(floor * 3);
});
test("usage errors are actionable and precede navigation", () => {
  const url = "https://x.com/demo/status/1";
  for (const args of [
    ["capture", url, "--ffps", "1"],
    ["run", url, "seak:5"],
    ["capture", url, "--from", "10", "--to", "5"],
    ["status", url, "--fps", "1"],
    ["capture", url, "--for", "2", "--every-frames", "0"],
    ["run", url, "goto:unknown"],
    ["preview", url, "--fields", "bad"],
    ["sessions", "extra"],
  ]) {
    const p = cli(...args);
    expect(p.code).toBe(2);
    expect(p.stderr).toBe("");
    expect(p.stdout).toContain("error:");
    expect(p.stdout).toContain("help:");
  }
});
test("canonical Reddit and X embeds ignore tracking and comment suffixes", () => {
  const path = "/r/vibecoding/comments/1yjswfe/";
  expect(
    embed("https://old.reddit.com" + path + "slug/comment/id/?utm=1"),
  ).toBe(embed("https://embed.reddit.com" + path));
  expect(embed("https://twitter.com/a/status/123")).toBe(
    embed("https://x.com/i/web/status/123"),
  );
  expect(() => embed("https://reddit.com.invalid" + path)).toThrow();
});
test("help is scoped", () => {
  for (const name of ["status", "capture", "preview", "sessions", "run"])
    expect(cli(name, "--help").stdout).toContain("usage");
  expect(cli("status", "--help").stdout).not.toContain("--crop");
});
import { selectBrowser } from "./browser";
test("Linux routes by post and installed engines, with explicit path precedence", () => {
  expect(selectBrowser("linux", true, true, true)).toBe("firefox");
  expect(selectBrowser("linux", false, true, true)).toBe("chromium");
  expect(selectBrowser("linux", false, true, false)).toBe("firefox");
  expect(selectBrowser("linux", true, false, true)).toBe("chromium");
  expect(selectBrowser("linux", true, true, true, "/opt/alt")).toBe("chromium");
  expect(selectBrowser("darwin", true, true, true)).toBe("webkit");
  expect(
    cli("status", "https://redd.it/1yjswfe", "--browser", "typo").code,
  ).toBe(2);
});
