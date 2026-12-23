import type { Options } from "./cli";
import { bin } from "./output";
import { positive } from "./timeline";

export function overview(duration: number, budget: number, target = 4) {
  if (!Number.isFinite(duration) || duration <= 0)
    throw Error(
      "This post has no finite duration. Use capture --from 0 --for 10 for a bounded window.",
    );
  return Math.min(target, budget / duration);
}
const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
export function guidance(
  post: string,
  o: Options,
  duration: number,
  backend: string,
) {
  const src = o.session ? "--session " + o.session : quote(post);
  const flags =
    " --crop" +
    (o.browser ? " --browser " + o.browser : "") +
    (o.backend ? " --backend " + o.backend : "") +
    (o.out ? " --out " + quote(o.out) : "");
  const short = duration <= positive(o["short-seconds"] ?? "60");
  const start = Math.floor(duration / 2);
  const prefix =
    (/^[~a-zA-Z0-9_./-]+$/.test(bin)
      ? bin
      : quote(bin.replace(/^~\//, (process.env.HOME ?? "~") + "/"))) + " ";
  return {
    requestedFps: Number(o.fps ?? 4),
    budget: Number(o.budget ?? 25),
    strategy: short ? "short" : "browse",
    next: short
      ? prefix +
        "get all " +
        src +
        " --fps 4 --limit " +
        Math.max(300, Math.ceil(duration * 4)) +
        " --sheet" +
        flags
      : prefix +
        "capture " +
        src +
        " --from " +
        start +
        " --for 10 --fps 2 --sheet" +
        flags,
    ...(short
      ? {}
      : {
          browse:
            prefix +
            "run " +
            src +
            (o.session
              ? ""
              : " --session clip-" + crypto.randomUUID().slice(0, 8)) +
            " seek:" +
            start +
            " mark:focus next:10 --fps 2 --sheet" +
            (o.browser ? " --browser " + o.browser : ""),
        }),
    sampling:
      backend === "yt-dlp"
        ? "Decoded frames. --every-frames 1 keeps every source frame."
        : "Player seeks. Rates above 1 FPS are supported. Frame strides assume a constant rate.",
  };
}
