import { cached, activateMedia } from "./addons";
import { join } from "node:path";
import { schedule } from "./timeline";
import { overview } from "./guide";
import type { Options } from "./cli";

export function mediaTools() {
  activateMedia();
  const yt = Bun.which("yt-dlp"),
    ff = Bun.which("ffmpeg") ?? cached("ffmpeg");
  return yt && ff ? { yt, ff } : null;
}
async function invoke(cmd: string[], cwd: string, timeout = 30000) {
  const p = Bun.spawn(cmd, {
    cwd,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const stop = () => p.kill();
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  const timer = setTimeout(stop, timeout);
  try {
    const [code, out, log] = await Promise.all([
      p.exited,
      new Response(p.stdout).text(),
      new Response(p.stderr).text(),
    ]);
    if (code !== 0)
      throw Error(
        cmd[0].endsWith("yt-dlp")
          ? /authentication|login required/i.test(log)
            ? "yt-dlp requires authentication for this post"
            : "yt-dlp could not resolve public video"
          : "FFmpeg could not decode the requested media or create the sheet",
      );
    return { out, log };
  } finally {
    clearTimeout(timer);
    process.off("SIGTERM", stop);
    process.off("SIGINT", stop);
  }
}
export class RangeError extends Error {}
export async function direct(
  post: string,
  dir: string,
  o: Options,
  sample: boolean,
  start: number,
  stop: number,
  fps: number,
  limit: number,
) {
  const tools = mediaTools();
  if (!tools) throw Error("Direct capture needs yt-dlp and ffmpeg on PATH");
  const { out } = await invoke(
    [
      tools.yt,
      "--ignore-config",
      "--no-playlist",
      "--no-cache-dir",
      "--socket-timeout",
      "8",
      "--retries",
      "0",
      "-f",
      sample && !o.native
        ? "bv*[protocol=https][height<=480]/bv*[protocol=https]/bv*"
        : "bv*[protocol=https]/bv*",
      "--print",
      "%(.{duration,url,is_live})j",
      "--",
      post,
    ],
    dir,
    20000,
  );
  const meta = JSON.parse(out.trim());
  const duration = Number(meta.duration);
  if (
    meta.is_live ||
    !(duration > 0 && Number.isFinite(duration)) ||
    !String(meta.url).startsWith("https://")
  )
    throw Error("Direct capture needs a finite HTTPS video");
  if (sample) fps = overview(duration, Number(o.budget ?? 25), fps);
  const end = Math.min(stop, duration),
    stride = Number(o["every-frames"]);
  let times: number[];
  try {
    times = schedule(start, end, stride ? 1 / (end - start) : fps, limit);
  } catch (e) {
    throw new RangeError((e as Error).message);
  }
  const shots: { time: number; requested?: number; path: string }[] = [];
  const sparse = !stride && 1 / fps > 10;
  const cap = Math.min(limit, 100000);
  for (const offset of sparse ? times : [start]) {
    const filter = stride
      ? "not(mod(n," + stride + "))"
      : sparse
        ? "1"
        : "gte(t,selected_n/" + fps + ")";
    const count = stride ? cap + 1 : sparse ? 1 : times.length;
    const { log } = await invoke(
      [
        tools.ff,
        "-nostdin",
        "-hide_banner",
        "-nostats",
        "-protocol_whitelist",
        "https,tls,tcp,crypto",
        "-rw_timeout",
        "10000000",
        "-ss",
        String(offset),
        "-i",
        meta.url,
        "-an",
        "-sn",
        "-map",
        "0:v:0",
        "-vf",
        "trim=duration=" + (end - offset) + ",select='" + filter + "',showinfo",
        "-fps_mode",
        "vfr",
        "-frames:v",
        String(count),
        "-start_number",
        String(shots.length + 1),
        "%05d.png",
      ],
      dir,
      120000,
    );
    const pts = Array.from(
      log.matchAll(
        /Parsed_showinfo[^\n]*?\bn:\s*\d+\s+pts:\s*-?\d+\s+pts_time:([\d.e+-]+)/gi,
      ),
      (m) => Number(m[1]),
    ).slice(0, count);
    if (!pts.length) throw Error("No decoded frames in requested window");
    for (const t of pts) {
      const index = shots.length;
      if (index >= cap)
        throw new RangeError(
          "Source frames exceed limit. Reduce range or set --limit (max 100000)",
        );
      const path = join(dir, String(index + 1).padStart(5, "0") + ".png");
      if (!Bun.file(path).size) throw Error("Missing decoded frame");
      shots.push({
        time: +(offset + t).toFixed(6),
        requested: stride ? undefined : times[index],
        path,
      });
    }
  }
  const sheets = [];
  if (o.sheet) {
    await invoke(
      [
        tools.ff,
        "-nostdin",
        "-v",
        "error",
        "-start_number",
        "1",
        "-i",
        "%05d.png",
        "-vf",
        "scale=320:180:force_original_aspect_ratio=decrease,pad=320:180:(ow-iw)/2:(oh-ih)/2,tile=3x4:padding=2",
        "-q:v",
        "3",
        "sheet-%03d.jpg",
      ],
      dir,
      120000,
    );
    for (let i = 0; i < shots.length; i += 12) {
      const path = join(
        dir,
        "sheet-" + String(i / 12 + 1).padStart(3, "0") + ".jpg",
      );
      if (!Bun.file(path).size) throw Error("Incomplete contact sheet");
      sheets.push({
        action: "sheet",
        path,
        count: Math.min(12, shots.length - i),
      });
    }
  }
  const manifest = join(dir, "manifest.jsonl");
  const details = {
    start,
    end,
    ...(stride ? { everyFrames: stride, estimated: false } : { fps }),
  };
  const rows = shots.map((shot) => ({
    action: "shot",
    post,
    duration,
    ...details,
    ...shot,
  }));
  await Bun.write(manifest, rows.map((r) => JSON.stringify(r) + "\n").join(""));
  return {
    duration,
    end,
    range: { action: "range", ...details, count: rows.length, manifest },
    rows,
    sheets,
  };
}
