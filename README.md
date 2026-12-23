# Vidseek

**A free and open-source CLI for sampling public X and Reddit videos.** Choose a time range, save timestamped frames, and review a contact sheet. Works with humans and coding agents on Linux and macOS.

Vidseek is [MIT licensed](LICENSE). It has no subscription, API key, or Vidseek account. Processing runs locally. Your machine contacts the source platform and its media hosts. Public posts can still require authentication or be unavailable.

## Install

With npm, install the [release archive](https://github.com/abhirup-dev/vidseek/releases/latest) in one command.

```sh
npm install -g https://github.com/abhirup-dev/vidseek/releases/download/v1.3.0/vidseek-1.3.0.tgz
```

The launcher uses Bun 1.5 or newer. If Bun is missing, the npm launcher fetches Bun 1.5.0 through npm on first use. To run from a source checkout with Bun already installed, use `./vidseek`. The core package reuses installed media tools and browsers.

## Start with a sample

```sh
vidseek --backends
vidseek sample "$URL" --budget 25 --session demo
```

Set `URL` to an HTTPS X status or Reddit post. The sample covers the full timeline, keeping up to 25 frames at a target of 4 FPS. Raise the budget to 100 or set `--fps` to change the target. The result includes a directory, a frame manifest, contact sheets and a suggested next command. Sampling preserves the session cursor.

## Inspect a moment

```sh
vidseek capture --session demo --from 10 --for 5 --fps 2 --sheet --out ./frames
vidseek run --session demo seek:12 mark:jump next:4 --fps 4 --crop
vidseek capture --session demo --from @jump --for 2 --fps 5 --jsonl
```

`get all` covers the full video at 1 FPS by default. Use `--backend yt-dlp --every-frames 1` for every decoded frame, and choose a suitable `--limit` (default 300). Use `--help` on each command for details. Output goes to a temporary directory unless you set `--out`. Named sessions store the post URL, cursor and marks locally.

## Backends

| Choice | Requirements | Best for |
| --- | --- | --- |
| `--backend yt-dlp` | yt-dlp and FFmpeg on PATH | Decoded frames and exact frame strides |
| `--browser firefox` | Firefox | Player controls and Reddit embeds |
| `--browser chromium` | Chromium or Chrome | Player controls and X embeds |
| `--browser webkit` | macOS | Built-in browser engine |

Auto mode tries local media tools for sampling and falls back to a headless player. Browser capture seeks by time, so adjacent frames can repeat. Browser frame strides assume constant FPS. A Reddit post may reject a direct request or challenge Chromium even when it plays in Firefox. A live stream without a known end cannot be sampled over its full duration.

Optional scoped packages enable first-use downloads of missing tools. Media setup uses Python 3, venv and pip. Browser setup uses Puppeteer's browser manager for Firefox or Chrome for Testing. These tools have their own licenses. Use `--backends` to inspect local availability without opening a post.

## Development

Run `bun test` for offline tests and `bun layout-check.ts firefox` for browser geometry checks. Build the npm packages with `bun packages.ts dist`. The bundled TOON encoder has its own [MIT notice](vendor/toon.LICENSE).
