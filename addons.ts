import { join, basename, dirname } from "node:path";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const base = join(homedir(), ".cache", "vidseek");
const addon = process.env.VIDSEEK_ADDON;
export const variant = addon ? basename(addon) : "core";
export function enabled(name: string) {
  if (!process.env.VIDSEEK_LAUNCHER) return;
  if (addon) return variant === name || variant === "all" ? addon : undefined;
  const scope = join(dirname(import.meta.dir), "@vidseek");
  return [name, "all"]
    .map((n) => join(scope, n))
    .find((p) => existsSync(join(p, "package.json")));
}
export function cached(name: string) {
  const link = join(base, name + ".path");
  if (!existsSync(link)) return;
  return Bun.which(require("node:fs").readFileSync(link, "utf8").trim());
}
export function activateMedia() {
  const bin = join(base, "media", "bin");
  if (existsSync(bin) && !process.env.PATH?.split(":").includes(bin))
    process.env.PATH += ":" + bin;
}
export async function prepareMedia() {
  const missing = ["yt-dlp", "ffmpeg"].filter(
    (n) => !Bun.which(n) && !cached(n),
  );
  if (!missing.length || !enabled("yt-dlp")) return;
  const env = join(base, "media"),
    python = join(env, "bin/python");
  async function run(cmd: string[]) {
    const p = Bun.spawn(cmd, { stdout: "pipe", stderr: "inherit" });
    const text = await new Response(p.stdout).text();
    if (await p.exited)
      throw Error("Media setup failed. Check Python 3, venv and pip.");
    return text.trim();
  }
  if (!existsSync(python)) await run(["python3", "-m", "venv", env]);
  await run([
    python,
    "-m",
    "pip",
    "install",
    "--only-binary=:all:",
    ...missing.map((n) => (n === "ffmpeg" ? "imageio-ffmpeg" : n)),
  ]);
  if (missing.includes("ffmpeg")) {
    const ff = await run([
      python,
      "-c",
      "import imageio_ffmpeg as i;print(i.get_ffmpeg_exe())",
    ]);
    if (!Bun.which(ff)) throw Error("FFmpeg wheel has no executable");
    await Bun.write(join(base, "ffmpeg.path"), ff);
  }
  activateMedia();
}
export async function prepareBrowser(name: string) {
  const root = enabled(name);
  if (!root || cached(name)) return;
  const loader = createRequire(join(root, "app.mjs"));
  const api = await import(
    pathToFileURL(loader.resolve("@puppeteer/browsers")).href
  );
  const platform = api.detectBrowserPlatform(),
    browser = name === "firefox" ? api.Browser.FIREFOX : api.Browser.CHROME;
  if (!platform) throw Error("Unsupported browser platform");
  await mkdir(base, { recursive: true });
  const buildId = await api.resolveBuildId(browser, platform, "stable");
  const installed = await api.install({
    browser,
    platform,
    buildId,
    cacheDir: join(base, "browsers"),
  });
  if (!Bun.which(installed.executablePath))
    throw Error("Browser download incomplete");
  await Bun.write(join(base, name + ".path"), installed.executablePath);
}
