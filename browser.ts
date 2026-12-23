import { cached, enabled, prepareBrowser, variant } from "./addons";
// One isolated browser per invocation, shared by player, resolver and local sheets.
import { homedir } from "node:os";
import { mediaTools } from "./direct";
import { Firefox } from "./firefox";
export type View = Bun.WebView | Awaited<ReturnType<Firefox["page"]>>;
const firefoxPath = () =>
  Bun.which("firefox") ??
  Bun.which("firefox-esr") ??
  Bun.which("/Applications/Firefox.app/Contents/MacOS/firefox") ??
  cached("firefox") ??
  Bun.which(homedir() + "/.local/share/vidseek/firefox/firefox");
const candidates = [
  "chromium",
  "chromium-browser",
  "google-chrome-stable",
  "google-chrome",
  "helium-browser",
  "chrome-headless-shell",
  "chromium-headless-shell",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
];
export function selectBrowser(
  platform: string,
  reddit: boolean,
  firefox: boolean,
  chrome: boolean,
  override?: string,
) {
  if (override) return "chromium";
  if (platform === "darwin") return "webkit";
  return firefox && (reddit || !chrome) ? "firefox" : "chromium";
}
function chromePath() {
  const override = process.env.BUN_CHROME_PATH;
  return override
    ? Bun.which(override)
    : (candidates.map((n) => Bun.which(n)).find(Boolean) ?? cached("chromium"));
}
export function doctor(requireReady = true) {
  const firefox = firefoxPath(),
    chromium = chromePath(),
    webkit = process.platform === "darwin";
  const direct = mediaTools();
  if (requireReady && !firefox && !chromium && !webkit && !direct)
    throw Error(
      "No backend available. Expose Firefox, Chromium or yt-dlp and FFmpeg on PATH.",
    );
  return {
    platform: process.platform,
    arch: process.arch,
    firefox: firefox || null,
    chromium: chromium || null,
    webkit,
    direct,
    sampling: direct
      ? "yt-dlp"
      : firefox || chromium || webkit
        ? "browser"
        : null,
    browserDefaults:
      firefox || chromium || webkit
        ? {
            x: new Browser("https://platform.twitter.com/").name,
            reddit: new Browser("https://embed.reddit.com/").name,
          }
        : null,
  };
}
export function backends() {
  const d = doctor(false);
  const tools = {
    "yt-dlp": Bun.which("yt-dlp"),
    ffmpeg: Bun.which("ffmpeg") ?? cached("ffmpeg") ?? null,
  };
  const missing = Object.entries(tools)
    .filter(([, path]) => !path)
    .map(([name]) => name);
  const engines = {
    firefox: d.firefox,
    chromium: d.chromium,
    webkit: d.webkit,
  };
  const browserRows = Object.entries(engines).map(([engine, found]) => ({
    backend: "browser",
    engine,
    status: found
      ? "installed"
      : engine === "webkit"
        ? "macOS only"
        : "missing",
    x: "embed",
    reddit: engine === "chromium" ? "may challenge" : "embed",
    stride: "estimated",
    player: true,
    postScreenshot: true,
    select: "--browser " + engine,
  }));
  return {
    platform: d.platform + " " + d.arch,
    package: variant,
    managed: ["yt-dlp", "chromium", "firefox"].filter((n) => enabled(n)),
    backends: [
      {
        backend: "yt-dlp",
        engine: "ffmpeg",
        status: missing.length ? "missing " + missing.join(" + ") : "installed",
        x: "direct",
        reddit: "may require login",
        stride: "decoded",
        player: false,
        postScreenshot: false,
        select: "--backend yt-dlp",
      },
      ...browserRows,
    ],
    shared:
      "X and Reddit URLs, sample, get all, capture, fractional or higher FPS, session cursor, PNG frames and sheets.",
    auto: { sampling: d.sampling, browser: d.browserDefaults },
    paths: { ...tools, firefox: d.firefox, chromium: d.chromium },
    limits:
      "Local detection only. Site access varies. Browser seeking may repeat frames. Player actions and marks use run.",
    ...(missing.length
      ? {
          setup:
            "Expose " +
            missing.join(" and ") +
            " on PATH or use @vidseek/yt-dlp.",
        }
      : {}),
  };
}
export class Browser {
  private firefox?: Firefox;
  private chromePath: string | null | undefined;
  readonly name: string;
  constructor(url: string, choice = "auto") {
    const override = process.env.BUN_CHROME_PATH;
    this.chromePath = chromePath();
    this.name =
      choice === "auto"
        ? selectBrowser(
            process.platform,
            !url.startsWith("https://platform.twitter.com/"),
            !!firefoxPath() ||
              (!this.chromePath &&
                !!enabled("firefox") &&
                (url.includes("reddit") || !enabled("chromium"))),
            !!this.chromePath,
            override,
          )
        : choice;
  }
  async page(): Promise<View> {
    if (this.name === "firefox") {
      if (!this.firefox) {
        if (!firefoxPath()) await prepareBrowser("firefox");
        const path = firefoxPath();
        if (!path) throw Error("Firefox missing. Choose --browser chromium");
        this.firefox = new Firefox();
        await this.firefox.start(path);
      }
      return this.firefox.page();
    }
    if (
      this.name === "chromium" &&
      !this.chromePath &&
      !process.env.BUN_CHROME_PATH
    ) {
      await prepareBrowser("chromium");
      this.chromePath = chromePath();
    }
    if (this.name === "chromium" && !this.chromePath)
      throw Error(
        "Set BUN_CHROME_PATH to an executable Chrome or Chromium binary, or choose --browser firefox.",
      );
    return new Bun.WebView({
      backend:
        this.name === "webkit"
          ? "webkit"
          : {
              type: "chrome",
              url: false,
              path: this.chromePath!,
              argv: ["--mute-audio"],
            },
      width: 520,
      height: 800,
      dataStore: "ephemeral",
    });
  }
  async sizePlayer(view: View) {
    // Linux Chromium's window height includes browser UI. Pin CSS and screenshot pixels.
    if (this.name === "chromium" && "cdp" in view)
      await view.cdp("Emulation.setDeviceMetricsOverride", {
        width: 520,
        height: 800,
        deviceScaleFactor: 1,
        mobile: false,
      });
  }
  async close() {
    await this.firefox?.close();
  }
}
