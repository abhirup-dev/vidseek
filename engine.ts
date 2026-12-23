import { enabled, prepareMedia } from "./addons";
import { direct, mediaTools, RangeError as DirectRangeError } from "./direct";
import { overview, guidance } from "./guide";
import { rm } from "node:fs/promises";
import { Browser, type View } from "./browser";
import {
  mkdir,
  mkdtemp,
  rename,
  appendFile,
  unlink,
  open,
} from "node:fs/promises";
import { resolve, join } from "node:path";
import { homedir, tmpdir } from "node:os";
import { embed, navigate } from "./posts";
import { player } from "./player";
import type { Options } from "./cli";
import { createInterface } from "node:readline";
import { Sheets } from "./sheets";
import { seconds, positive, schedule } from "./timeline";
export async function run(
  o: Options,
  args: string[],
  emit: (row: Record<string, any>) => void,
  ready: () => void,
  command = "run",
) {
  const sample = command === "sample",
    whole = sample || command === "get";
  const supplied = args[0]?.startsWith("https://") ? args.shift() : undefined;
  const range =
    o.from !== undefined || o.to !== undefined || o.for !== undefined;
  if (
    range &&
    (args.length ||
      Number(o.to !== undefined) + Number(o.for !== undefined) !== 1)
  )
    throw Error("Use --to or --for with optional --from and no actions");
  if (
    (o.fps !== undefined && o["every-frames"] !== undefined) ||
    (o["source-fps"] !== undefined && o["every-frames"] === undefined)
  )
    throw Error("Choose --fps or --every-frames [--source-fps F]");
  let fps = positive(o.fps ?? ".5"),
    stride = positive(o["every-frames"] ?? "1", true);
  let source = o["source-fps"] === undefined ? 0 : positive(o["source-fps"]);
  let frameMode = o["every-frames"] !== undefined;
  const limit = positive(o.limit ?? "300", true);
  const root = join(homedir(), ".local/state/embed-watch");
  let sheets: Sheets | undefined;
  let file = "",
    locked = false,
    view: View | undefined,
    driver: Browser | undefined;
  const interrupt = async (signal: NodeJS.Signals) => {
    await driver?.close().catch(() => {});
    if (locked) await unlink(file + ".lock").catch(() => {});
    process.exit(signal === "SIGINT" ? 130 : 143);
  };
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  try {
    let saved:
      | { post: string; cursor: number; marks: Record<string, number> }
      | undefined;
    if (o.session !== undefined) {
      if (!/^[a-zA-Z0-9_-]{1,80}$/.test(o.session))
        throw Error("Invalid session name");
      await mkdir(root, { recursive: true, mode: 0o700 });
      file = join(root, o.session + ".json");
      const lock = await open(file + ".lock", "wx").catch((e) => {
        if (e.code === "EEXIST")
          throw Error("Session busy. Check owner PID in " + file + ".lock");
        throw e;
      });
      locked = true;
      await lock.writeFile(String(process.pid));
      await lock.close();
      if (await Bun.file(file).exists()) saved = await Bun.file(file).json();
    }
    const post = supplied || saved?.post;
    if (!post) throw Error("Provide an HTTPS post URL on the first run");
    const url = embed(post);
    if (saved && embed(saved.post) !== url)
      throw Error("Session belongs to another post. Choose a new name");
    const marks: Record<string, number> = Object.assign(
      Object.create(null),
      saved?.marks,
    );
    let cursor = saved?.cursor ?? 0;
    async function save() {
      if (!file) return;
      await Bun.write(file + ".tmp", JSON.stringify({ post, cursor, marks }));
      await rename(file + ".tmp", file);
    }
    const time = (s: string) => {
      if (!s.startsWith("@")) return seconds(s);
      const n = marks[s.slice(1)];
      if (n === undefined) throw Error("Unknown mark " + s);
      return n;
    };
    let from = 0,
      to = Infinity;
    if (range) {
      const start = time(o.from ?? String(cursor));
      const end = o.to !== undefined ? time(o.to) : start + seconds(o.for!);
      if (end <= start) throw Error("Empty or reversed range");
      from = start;
      to = end;
      args.push("seek:" + start, "until:" + end);
    }
    if (!args.length)
      args.push("play", "shot", "wait:2", "shot", "wait:2", "shot");
    if (args.every((a) => a === "marks")) {
      await save();
      emit({ post, cursor, marks });
      return;
    }
    const known = new Set(Object.keys(marks));
    for (const a of args) {
      if (a.startsWith("mark:")) known.add(a.slice(5));
      const ref = a.match(/^(?:goto:|(?:seek|until):@)(.+)$/)?.[1];
      if (ref && !known.has(ref)) throw Error("Unknown mark " + ref);
    }
    ready();

    const base = resolve(o.out ?? tmpdir());
    await mkdir(base, { recursive: true });
    const newDir = () => mkdtemp(join(base, "vidseek-"));
    if (
      (range || whole) &&
      o.backend !== "browser" &&
      !o.browser &&
      !o["source-fps"] &&
      (mediaTools() || enabled("yt-dlp") || o.backend === "yt-dlp")
    ) {
      const dir = await newDir();
      let data;
      try {
        await prepareMedia();
        data = await direct(post, dir, o, sample, from, to, fps, limit);
      } catch (e) {
        await rm(dir, { recursive: true, force: true });
        if (o.backend === "yt-dlp" || e instanceof DirectRangeError) throw e;
        emit({
          action: "fallback",
          reason: (e as Error).message.split("\n")[0].slice(0, 120),
        });
      }
      if (data) {
        if (!sample) cursor = data.end;
        await save();
        emit({
          action: "open",
          backend: "yt-dlp",
          post,
          dir,
          cursor,
          marks,
          duration: data.duration,
          manifest: data.range.manifest,
        });
        emit(data.range);
        data.rows.forEach(emit);
        data.sheets.forEach(emit);
        if (sample)
          emit({
            action: "guide",
            ...guidance(post, o, data.duration, "yt-dlp"),
          });
        return;
      }
    }
    driver = new Browser(url, o.browser);
    const dir = await newDir();
    if (o.sheet || o.crop) {
      sheets = new Sheets(dir, !!o.sheet, !!o.crop, emit, await driver.page());
      await sheets.init();
    }
    const manifest = join(dir, "manifest.jsonl");
    const browser = (view = await driver.page());
    const { state, until, play, seek: move, detect, capture } = player(browser);
    async function seek(t: number) {
      await move(t);
      cursor = t;
    }
    let count = 0;
    async function shot(requested?: number, details = {}) {
      const { image, s } = await capture(!!sheets);
      const name =
        String(++count).padStart(5, "0") +
        "-" +
        (s.time ?? 0).toFixed(4) +
        "s.png";
      const path = join(dir, name);

      const png = o.native
        ? image
        : await new Bun.Image(image).resize(520, 800).png().buffer();
      if (!o.crop) await Bun.write(path, png);
      await sheets?.add(
        png,
        { time: s.time, box: s.box, viewport: s.viewport },
        path,
      );
      const row = { action: "shot", post, path, requested, ...details, ...s };
      await appendFile(manifest, JSON.stringify(row) + "\n");
      emit(row);
    }
    async function batch(end: number) {
      const start = cursor;
      const d = (await state("pause")).duration;
      if (d !== null) end = Math.min(d, end);
      if (frameMode && !source) source = await detect();
      const rate = frameMode ? source / stride : fps;
      const times = schedule(start, end, rate, limit);
      const details = {
        start,
        end,
        fps: rate,
        ...(frameMode
          ? {
              sourceFps: source,
              everyFrames: stride,
              estimated: !o["source-fps"],
            }
          : {}),
      };
      emit({ action: "range", ...details, count: times.length, manifest });
      for (const t of times) {
        if (
          t !== start ||
          frameMode ||
          Math.abs((await state()).time - t) > 0.001
        )
          await seek(t);
        await shot(t, details);
        cursor = Math.min(end, t + 1 / rate);
        await save();
      }
      await sheets?.flush();
      cursor = end;
      await save();
      await seek(end);
    }
    async function action(input: string) {
      const [cmd, ...parts] = input.split(":");
      const arg = parts.join(":");
      if (
        parts.length &&
        ["status", "marks", "center", "play", "pause", "shot"].includes(cmd)
      )
        throw Error("Unexpected argument");
      const s = await state();
      if (!s.visible) throw Error("Player unavailable");
      if (!s.paused) cursor = s.time;
      switch (cmd) {
        case "shot":
          await shot();
          await save();
          return;
        case "marks":
        case "status":
          break;
        case "fps":
          fps = positive(arg);
          frameMode = false;
          break;
        case "wait":
          await Bun.sleep(seconds(arg) * 1000);
          break;
        case "pause":
          cursor = (await state("pause")).time;
          break;
        case "play":
          await play();
          break;
        case "seek":
          await seek(time(arg));
          break;
        case "skip":
          await seek(
            cursor +
              (arg.startsWith("-") ? -1 : 1) *
                seconds(arg.replace(/^[+-]/, "")),
          );
          break;
        case "mark":
          if (!/^[a-zA-Z0-9_-]+$/.test(arg)) throw Error("Invalid mark name");
          marks[arg] = cursor;
          break;
        case "goto":
          await seek(time("@" + arg));
          break;
        case "next":
          await batch(cursor + seconds(arg));
          break;
        case "until":
          await batch(time(arg));
          break;
        case "center":
        case "click": {
          const xy =
            cmd === "center"
              ? (await state("focus")).center
              : arg.split(",").map(seconds);
          if (
            xy.length !== 2 ||
            xy[0] < 0 ||
            xy[1] < 0 ||
            xy[0] >= 520 ||
            xy[1] >= 800
          )
            throw Error("Click outside viewport");
          await browser.click(xy[0], xy[1]);
          await Bun.sleep(300);
          cursor = (await state()).time;
          break;
        }
        default:
          throw Error("Unknown action " + input + " (see --help)");
      }
      const after = await state();
      if (!after.paused || cmd === "wait") cursor = after.time;
      await save();
      emit({ action: input, ...after, cursor, marks });
    }
    try {
      let timer;
      try {
        await Promise.race([
          navigate(browser, url, driver),
          new Promise((_, reject) => {
            timer = setTimeout(
              () => reject(Error("Navigation timed out")),
              25000,
            );
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
      await driver.sizePlayer(browser);
      await until((v) => v.visible, "No visible video in embed");
      await play();
      await state("pause");
      if (whole) {
        const duration = (await state()).duration;
        if (!duration || !Number.isFinite(duration))
          throw Error("Use capture --from 0 --for 10 for a bounded window");
        if (sample) {
          const rate = overview(duration, Number(o.budget ?? 25), fps);
          emit({
            action: "open",
            backend: driver.name,
            post,
            dir,
            manifest,
            cursor,
            marks,
            duration,
          });
          const times = schedule(0, duration, rate, 300);
          emit({
            action: "range",
            start: 0,
            end: duration,
            fps: rate,
            count: times.length,
            manifest,
          });
          for (const t of times) {
            await move(t);
            await shot(t, { start: 0, end: duration, fps: rate });
          }
          await sheets?.flush();
          await save();
          emit({
            action: "guide",
            ...guidance(post, o, duration, driver.name),
          });
          return;
        }
        args.splice(0, args.length, "seek:0", "until:" + duration);
      }
      const firstSeek = args[0]?.startsWith("seek:") ? args.shift() : undefined;
      if (firstSeek) cursor = time(firstSeek.slice(5));
      await seek(cursor);
      emit({
        action: "open",
        backend: driver.name,
        post,
        dir,
        manifest,
        cursor,
        marks,
        duration: (await state()).duration,
      });
      if (firstSeek) {
        await save();
        emit({ action: firstSeek, ...(await state()), cursor, marks });
      }
      const interactive = args.at(-1) === "interactive";
      if (interactive) args.pop();
      for (const a of args) await action(a);
      if (interactive) {
        await action("status");
        const lines = createInterface({
          input: process.stdin,
          terminal: false,
        });
        for await (const line of lines) {
          if (line.trim() === "quit") break;
          try {
            await action(line.trim());
          } catch (e) {
            emit({
              error: String(e),
              help: "Try status, seek:0, shot or quit",
            });
          }
        }
      }
      await sheets?.flush();
    } catch (e) {
      const diagnostic = join(dir, "diagnostic.png");
      await browser
        .screenshot()
        .then((b) => Bun.write(diagnostic, b))
        .then(() => emit({ diagnostic }))
        .catch(() => {});
      throw e;
    }
  } finally {
    if (driver?.name !== "firefox") {
      sheets?.close();
      view?.close();
    }
    try {
      await driver?.close();
    } finally {
      process.off("SIGINT", interrupt);
      process.off("SIGTERM", interrupt);
      if (locked) await unlink(file + ".lock");
    }
  }
}
