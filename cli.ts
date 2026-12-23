import { variant } from "./addons";
// Command grammar and validation for vidseek. Run ./vidseek --help.
import { parseArgs } from "node:util";
import { home, print, fields, report, bin } from "./output";
import { seconds, positive } from "./timeline";
import { doctor, backends } from "./browser";
import { run } from "./engine";
const common = "browser session out crop sheet native fields profile jsonl";
const rate = "fps every-frames source-fps limit";
const commands = {
  sample: common + " backend budget fps short-seconds",
  get: common + " backend " + rate,
  capture: common + " " + rate + " from for to backend",
  preview: common,
  status: "browser session profile jsonl",
  run: common + " " + rate,
  sessions: "",
  doctor: "",
};
type Command = keyof typeof commands;
const bool = "sheet crop native profile jsonl".split(" ");
export type Options = Partial<
  Record<
    | "backend"
    | "budget"
    | "short-seconds"
    | "browser"
    | "session"
    | "out"
    | "fields"
    | "from"
    | "to"
    | "for"
    | "fps"
    | "every-frames"
    | "source-fps"
    | "limit",
    string
  > &
    Record<"crop" | "sheet" | "native" | "profile" | "jsonl", boolean>
>;
const usage = {
  sample:
    "sample URL [--budget 25] [--fps 4] [--short-seconds 60]   Start here. Aim for 4 FPS, reducing the rate to fit the budget (1–100) across the timeline. Saves sheets and suggests the next command. Leaves the cursor unchanged.\n  sample URL --budget 100 --fps 5",
  get: "get all URL [--fps 1 | --every-frames N]   Cover the full duration from zero. Defaults to one image per second, limit 300.\n  get all URL --fps 2 --sheet\n  get all URL --backend yt-dlp --every-frames 1 --limit 1800",
  doctor:
    "doctor   Detect local browser binaries and platform defaults without loading a post.\n  doctor\n  doctor --help",
  capture:
    "capture URL [--from T] (--for S | --to T) [--fps .5 | --every-frames N]\nSamples [start,end) clipped to duration. Start defaults to the session cursor or 0. Times accept seconds, mm:ss, hh:mm:ss or @mark. Direct strides count decoded frames. Browser strides assume constant FPS. --source-fps forces browser detection override. --limit defaults to 300.\n  capture URL --from 5 --for 10 --fps .5 --sheet\n  capture --session demo --from @jump --to 0:18 --every-frames 2 --crop",
  preview:
    "preview URL   Play and take three screenshots two seconds apart.\n  preview URL --sheet\n  preview --session demo --crop",
  status:
    "status URL   Read duration, center and cursor.\n  status URL\n  status --session demo",
  sessions: "sessions   List saved sessions locally.\n  sessions\n  vidseek",
  run: "run URL ACTION...   Ordered actions. Use seconds or mm:ss.\n  play pause wait:S seek:T skip:+S skip:-S shot center click:X,Y status\n  mark:NAME marks goto:NAME next:S until:T fps:RATE interactive (last, quit or EOF)\n  run URL --session demo seek:12 mark:jump next:10 --fps .5\n  run --session demo goto:jump play wait:1 shot\n  run URL interactive\nDefault .5 FPS, 300 shots per range. --every-frames N uses detected constant FPS or --source-fps.",
};
function help(c?: Command) {
  if (!c)
    return {
      bin,
      start: bin + " sample <url>",
      discovery: bin + " --backends",
      description:
        "Vidseek is a free and open-source CLI (MIT) for X and Reddit videos. Auto uses local yt-dlp + FFmpeg for sampling when available, then an embedded player. Player actions use the browser.",
      commands: Object.keys(commands).map(
        (k) => usage[k as Command].split("\n")[0],
      ),
      examples: [
        bin + " capture <url> --for 10 --sheet",
        bin + " run <url> --session demo seek:5 mark:start next:10",
      ],
      help: "Use <command> --help. URL alone previews. URL followed by actions or ranges is also supported.",
    };
  const flags = commands[c]
    .split(" ")
    .filter(Boolean)
    .map((f) => "--" + f);
  return {
    usage: usage[c].split("\n").map((s) => s.trim()),
    ...(flags.includes("--backend")
      ? {
          backend:
            "--backend auto|yt-dlp|browser. --browser forces player capture. Direct frames are video only. Sample prefers up to 480p unless --native. Use capture --backend browser without --crop for post context.",
        }
      : {}),
    flags: [...flags, "--help"],
    ...(c !== "sessions" && c !== "doctor"
      ? {
          browser:
            "--browser auto (default), firefox, chromium or webkit (macOS). Linux prefers Firefox for Reddit and Chromium for X.",
          source:
            "HTTPS X status, Reddit permalink, redd.it link or --session NAME. Sessions remember the URL, cursor and marks.",
          output:
            "TOON by default. --jsonl streams full events. --profile reports timings, PNG bytes and sampled CLI RSS (excludes child processes).",
        }
      : {}),
    ...(flags.includes("--out")
      ? {
          images:
            "--out DIR (default temporary), --crop player only, --native Retina, --sheet contact sheets. Click coordinates use 520x800. --fields time,path by default.",
          fields,
        }
      : {}),
  };
}
function validate(input: string, index: number, args: string[]) {
  const [cmd, ...parts] = input.split(":"),
    v = parts.join(":");
  if (
    ["status", "marks", "center", "play", "pause", "shot"].includes(cmd) &&
    !parts.length
  )
    return;
  if (cmd === "interactive" && input === cmd && index === args.length - 1)
    return;
  if (["mark", "goto"].includes(cmd) && /^[\w-]+$/.test(v)) return;
  if (["seek", "until"].includes(cmd) && /^@[\w-]+$/.test(v)) return;
  if (["seek", "until", "wait", "next"].includes(cmd)) {
    if (!seconds(v) && cmd === "next")
      throw Error("next needs a positive duration");
    return;
  }
  if (cmd === "skip") {
    seconds(v.replace(/^[+-]/, ""));
    return;
  }
  if (cmd === "fps") {
    positive(v);
    return;
  }
  if (cmd === "click" && /^\d+,\d+$/.test(v)) {
    const [x, y] = v.split(",").map(Number);
    if (x < 520 && y < 800) return;
  }
  throw Error("Invalid action " + input);
}
export async function main(argv: string[]) {
  if (argv[0] === "--backends" || argv[0] === "backends") {
    if (argv.length === 1) print(backends());
    else if (argv.length === 2 && argv[1] === "--jsonl")
      console.log(JSON.stringify(backends()));
    else if (argv.length === 2 && argv[1] === "--help")
      print({
        usage:
          "--backends [--jsonl]   List local engines and capabilities without opening a post.",
      });
    else {
      print({ error: "Use --backends [--jsonl]" });
      process.exitCode = 2;
    }
    return;
  }
  const explicit = Object.hasOwn(commands, argv[0])
    ? (argv.shift() as Command)
    : undefined;
  const cmd =
    explicit ??
    (!argv.length
      ? "sessions"
      : argv.some((a) => /^--(from|for|to)(=|$)/.test(a))
        ? "capture"
        : "run");
  if (argv.includes("--help") || argv.includes("-h")) {
    print(help(explicit));
    return;
  }
  let runtime = false,
    output: ReturnType<typeof report> | undefined;
  try {
    const options = Object.fromEntries(
      commands[cmd]
        .split(" ")
        .filter(Boolean)
        .map((k) => [
          k,
          { type: bool.includes(k) ? "boolean" : "string" } as const,
        ]),
    );
    const parsed = parseArgs({
      args: argv,
      options,
      allowPositionals: true,
      tokens: true,
    });
    const seen = new Set<string>();
    for (const token of parsed.tokens)
      if (token.kind === "option") {
        if (seen.has(token.name)) throw Error("Repeated --" + token.name);
        seen.add(token.name);
      }
    const o = parsed.values as Options,
      args = parsed.positionals;
    if (cmd === "sample" || cmd === "get") {
      if (cmd === "get" && args.shift() !== "all")
        throw Error("Use get all URL");
      if (cmd === "sample") {
        o.fps ??= "4";
        o.sheet = true;
        o.crop = true;
        positive(o["short-seconds"] ?? "60");
        if (positive(o.budget ?? "25", true) > 100)
          throw Error("Budget cannot exceed 100");
      } else if (!o["every-frames"]) o.fps ??= "1";
    }
    if (
      o.backend !== undefined &&
      !["auto", "browser", "yt-dlp"].includes(o.backend)
    )
      throw Error("Choose --backend auto, browser or yt-dlp");
    if (o.backend === "yt-dlp" && (o.browser || o["source-fps"]))
      throw Error("--browser and --source-fps need browser capture");
    if (cmd === "doctor") {
      if (args.length) throw Error("doctor takes no arguments");
      runtime = true;
      print(doctor());
      return;
    }
    if (cmd === "sessions") {
      if (args.length) throw Error("sessions takes no arguments");
      runtime = true;
      await home();
      return;
    }
    if (
      !o.browser &&
      o.backend !== "yt-dlp" &&
      ["chromium", "firefox"].includes(variant)
    )
      o.browser = variant;
    if (
      o.browser !== undefined &&
      !["auto", "firefox", "chromium", "webkit"].includes(o.browser)
    )
      throw Error("Choose --browser auto, firefox, chromium or webkit (macOS)");
    if (o.browser === "webkit" && process.platform !== "darwin")
      throw Error("WebKit requires macOS");
    const actions = args.slice(args[0]?.startsWith("https://") ? 1 : 0);
    if (!o.session && !args[0]?.startsWith("https://"))
      throw Error("Provide an HTTPS post URL or --session NAME");
    if (cmd !== "run" && actions.length)
      throw Error("Unexpected argument " + actions[0]);
    if (cmd === "status") args.push("status");
    if (
      cmd === "run" &&
      actions.length &&
      !actions.some((a) => /^(shot|next:|until:|interactive)/.test(a)) &&
      ["fields", "out", "crop", "sheet", "native"].some((k) => seen.has(k))
    )
      throw Error("Image options need shot, next:S or until:T");
    if (o.fields === "")
      throw Error("Supply --fields time,path or omit --fields");
    if (o.out === "") throw Error("--out needs a directory");
    if (cmd === "capture" && o.for === undefined && o.to === undefined)
      throw Error("Specify --for SECONDS or --to TIME");
    if (cmd === "run" && explicit && !actions.length)
      throw Error("Provide at least one action");
    actions.forEach(validate);
    if (
      cmd === "run" &&
      rate.split(" ").some((k) => seen.has(k)) &&
      !actions.some((a) => /^(next:|until:|interactive)/.test(a))
    )
      throw Error("Sampling flags require next:S, until:T or capture");
    if (o.profile && (o.jsonl || actions.includes("interactive")))
      throw Error("--profile requires a non-streaming command");
    if (o.fields && (o.jsonl || actions.includes("interactive")))
      throw Error("--fields requires a non-streaming command");
    const cols = (o.fields ?? "time,path").split(",");
    if (cols.some((k) => !fields.includes(k)))
      throw Error("Unknown field. Choose " + fields.join(","));
    output = report(
      cols,
      !!o.profile,
      actions.includes("interactive"),
      !!o.jsonl,
    );
    await run(
      o,
      args,
      output.emit,
      () => {
        runtime = true;
      },
      cmd,
    );
    output.finish();
  } catch (e) {
    const raw = e instanceof Error ? e.message : String(e);
    const message =
      /NSURLErrorDomain|WebKitErrorDomain|Navigation failed/i.test(raw)
        ? "The post failed to load. Retry with its full permalink."
        : raw;
    if (/exceed limit|Seek outside video|Empty or reversed range/.test(message))
      runtime = false;
    const failure = {
      error: message.split("\n")[0].split(". To specify a positional")[0],
      help:
        cmd === "doctor"
          ? "Set BUN_CHROME_PATH or expose Firefox on PATH and run vidseek doctor."
          : message.includes("Reddit blocked")
            ? "Check vidseek doctor for an available Firefox backend. Reddit can deny access to public embeds."
            : runtime
              ? "Retry with " +
                bin +
                " status <full-post-url> or choose another public video post."
              : help(cmd),
    };
    if (output) output.finish(failure);
    else print(failure);
    process.exitCode = runtime ? 1 : 2;
  }
}
