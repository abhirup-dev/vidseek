// Compact AXI output for vidseek. The on-disk manifest stays JSONL.
import { encode } from "./vendor/toon.mjs";
import { basename, join } from "node:path";
import { homedir } from "node:os";
import { readdir } from "node:fs/promises";
export const bin = (
  process.env.VIDSEEK_LAUNCHER ||
  (import.meta.dir.startsWith("/$bunfs/")
    ? process.execPath
    : join(import.meta.dir, "vidseek"))
).replace(homedir(), "~");
export const print = (obj: object) => console.log(encode(obj));
export async function home() {
  const dir = join(homedir(), ".local/state/embed-watch");
  const files = await readdir(dir).catch((e) => {
    if (e.code === "ENOENT") return [];
    throw e;
  });
  const sessions = [];
  for (const name of files.filter((f) => f.endsWith(".json"))) {
    const { post, cursor, marks } = await Bun.file(join(dir, name)).json();
    sessions.push({
      name: name.slice(0, -5),
      post,
      cursor,
      marks: Object.keys(marks).length,
    });
  }
  print({
    bin,
    description: "Start with " + bin + " sample <url>",
    sessions: sessions.length ? sessions : "0 saved sessions",
    help: [
      bin + " capture <url> --for 10 --sheet",
      bin + " run <url> --session <name> seek:5 mark:start next:10",
      ...(sessions.length ? [bin + " capture --session <name> --for 10"] : []),
    ],
  });
}
export const fields = [
  "time",
  "path",
  "requested",
  "duration",
  "paused",
  "center",
  "box",
  "elementBox",
  "viewport",
  "clipped",
  "post",
  "fps",
  "sourceFps",
  "everyFrames",
];
type Row = Record<string, any>;
export function report(
  columns: string[],
  profile: boolean,
  interactive: boolean,
  legacy: boolean,
) {
  const start = performance.now();
  let bytes = 0,
    opened = 0,
    first = 0,
    info: Row = {},
    last: Row = {},
    diagnostic: string | undefined;
  const frames: Row[] = [],
    sheets: string[] = [],
    ranges: Row[] = [];
  let guide: Row | undefined, fallback: string | undefined;
  let peakRss = 0;
  function emit(r: Row) {
    if (profile) peakRss = Math.max(peakRss, process.memoryUsage.rss());
    if (legacy) {
      console.log(JSON.stringify(r));
      return;
    }
    if (interactive) {
      print(r);
      return;
    }
    if (r.diagnostic) {
      diagnostic = r.diagnostic;
      return;
    }
    switch (r.action) {
      case "guide": {
        const { action, ...rest } = r;
        guide = rest;
        break;
      }
      case "fallback":
        fallback = r.reason;
        break;
      case "open":
        info = r;
        opened = performance.now();
        break;
      case "range": {
        const { action, manifest, ...range } = r;
        ranges.push(range);
        break;
      }
      case "shot":
        bytes += Bun.file(r.path).size;
        first ||= performance.now();
        frames.push(
          Object.fromEntries(
            columns.map((k) => [
              k,
              k === "path" ? basename(r.path) : (r[k] ?? null),
            ]),
          ),
        );
        break;
      case "sheet":
        sheets.push(basename(r.path));
        break;
      default:
        last = r;
    }
  }
  function finish(error?: Row) {
    if (legacy || interactive) {
      if (error) legacy ? console.log(JSON.stringify(error)) : print(error);
      return;
    }
    const end = performance.now(),
      sec = (ms: number) => +(ms / 1000).toFixed(3);
    const result: Row = {};
    if (info.post)
      Object.assign(result, {
        post: info.post,
        backend: info.backend,
        duration: info.duration,
        cursor: last.cursor ?? info.cursor,
      });
    if (last.post) result.post = last.post;
    if (last.cursor !== undefined) result.cursor = last.cursor;
    if (last.paused !== undefined) result.paused = last.paused;
    if (last.center && last.action === "status") result.center = last.center;
    const marks = last.marks ?? info.marks ?? {};
    if (Object.keys(marks).length || last.action === "marks" || last.post)
      result.marks = Object.keys(marks).length ? marks : "0 saved marks";
    if (ranges.length) result.ranges = ranges;
    if (frames.length)
      Object.assign(result, {
        directory: info.dir,
        manifest: "manifest.jsonl",
        frames,
      });
    if (sheets.length) result.sheets = sheets;
    if (profile)
      result.profile = {
        elapsedSec: sec(end - start),
        playerReadySec:
          opened && info.backend !== "yt-dlp" ? sec(opened - start) : null,
        firstShotSec:
          first && info.backend !== "yt-dlp" ? sec(first - start) : null,
        shots: frames.length,
        sampledCliRssMiB: +(peakRss / 1048576).toFixed(1),
        pngBytes: frames.length ? bytes : 0,
      };
    if (diagnostic) result.diagnostic = diagnostic;
    if (fallback) result.fallback = fallback;
    if (guide) Object.assign(result, guide);
    if (!guide && !error && frames.length && info.post)
      result.help = [
        bin +
          " capture " +
          JSON.stringify(info.post) +
          " --from <seconds> --for 2 --fps 4 --sheet",
      ];
    print({ ...result, ...error });
  }
  return { emit, finish };
}
