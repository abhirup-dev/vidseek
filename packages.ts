// Build registry-ready package directories without installing or publishing.
import { join, resolve } from "node:path";
import { mkdir, chmod } from "node:fs/promises";
if (!Bun.argv[2]) throw Error("Usage: bun packages.ts OUTPUT_DIR");
const root = resolve(Bun.argv[2]);
const version = Bun.spawnSync([
  process.execPath,
  join(import.meta.dir, "watch.ts"),
  "--version",
])
  .stdout.toString()
  .trim();
for (const variant of ["core", "firefox", "chromium", "yt-dlp", "all"]) {
  const core = variant === "core",
    bin = core ? "vidseek" : "vidseek-" + variant;
  const dir = join(root, core ? "vidseek" : "@vidseek/" + variant);
  await mkdir(dir, { recursive: true });
  const dependencies: Record<string, string> = core ? {} : { vidseek: version };
  if (["firefox", "chromium", "all"].includes(variant))
    dependencies["@puppeteer/browsers"] = "3.3.3";
  await Bun.write(
    join(dir, "package.json"),
    JSON.stringify(
      {
        name: core ? "vidseek" : "@vidseek/" + variant,
        version,
        type: "module",
        main: "app.mjs",
        bin: { [bin]: bin },
        dependencies,
        files: [bin, "app.mjs", "toon.LICENSE"],
        license: "MIT",
        description:
          "Free and open-source CLI for sampling X and Reddit videos as timestamped frames and contact sheets." +
          (core ? "" : " Includes the " + variant + " backend option."),
        homepage: "https://github.com/abhirup-dev/vidseek#readme",
        repository: {
          type: "git",
          url: "git+https://github.com/abhirup-dev/vidseek.git",
        },
        bugs: { url: "https://github.com/abhirup-dev/vidseek/issues" },
        keywords: [
          "video",
          "screenshots",
          "cli",
          "ffmpeg",
          "reddit",
          "twitter",
          "agents",
        ],
        publishConfig: { access: "public" },
        os: ["linux", "darwin"],
      },
      null,
      2,
    ),
  );
  for (const asset of ["README.md", "LICENSE"])
    await Bun.write(join(dir, asset), Bun.file(join(import.meta.dir, asset)));
  const launcher = join(dir, bin);
  await Bun.write(
    launcher,
    `#!/bin/sh
set -eu
here=$(dirname "$(realpath "$0")")
export VIDSEEK_LAUNCHER="$here/${bin}"
if command -v bun >/dev/null; then exec bun "$here/app.mjs" "$@"; fi
exec npm exec --yes --package=bun@1.5.0 -- bun "$here/app.mjs" "$@"
`,
  );
  await chmod(launcher, 0o755);
  if (core) {
    const result = await Bun.build({
      entrypoints: [join(import.meta.dir, "watch.ts")],
      minify: true,
      target: "bun",
      external: ["@puppeteer/browsers"],
    });
    if (!result.success) throw new AggregateError(result.logs);
    await Bun.write(join(dir, "app.mjs"), result.outputs[0]);
    await Bun.write(
      join(dir, "toon.LICENSE"),
      Bun.file(join(import.meta.dir, "vendor/toon.LICENSE")),
    );
  } else {
    await Bun.write(
      join(dir, "app.mjs"),
      `process.env.VIDSEEK_ADDON=import.meta.dir;
await import("vidseek");
`,
    );
  }
}
