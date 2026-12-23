import type { View } from "./browser";
// This function runs in the embed. Reddit nests its video inside open shadow roots.
function inspect(command: string, seconds: number) {
  const roots: (Document | ShadowRoot)[] = [document];
  const videos: HTMLVideoElement[] = [];
  for (const root of roots) {
    for (const node of root.querySelectorAll("*"))
      if (node.shadowRoot) roots.push(node.shadowRoot);
    for (const candidate of root.querySelectorAll("video")) {
      const box = candidate.getBoundingClientRect();
      if (
        box.width &&
        box.height &&
        candidate.checkVisibility({
          opacityProperty: true,
          visibilityProperty: true,
        })
      )
        videos.push(candidate);
    }
  }
  if (videos.length > 1) return { missing: "Multiple visible video players" };
  const v = videos[0];
  if (v) {
    if (command === "sample") {
      return new Promise<number[]>((resolve, reject) => {
        const times: number[] = [];
        const stop = () => {
          v.pause();
          v.cancelVideoFrameCallback(id);
          clearTimeout(timer);
          resolve(times);
        };
        const frame: VideoFrameRequestCallback = (_, m) => {
          times.push(m.mediaTime);
          if (times.length >= 14) stop();
          else id = v.requestVideoFrameCallback(frame);
        };
        let id = v.requestVideoFrameCallback(frame);
        const timer = setTimeout(stop, 4000);
        v.muted = true;
        v.play().catch(reject);
      });
    }
    if (command === "focus")
      v.scrollIntoView({ block: "center", behavior: "instant" });
    if (command === "pause") v.pause();
    if (command === "play") {
      v.muted = true;
      v.play().catch(() => {});
    }
    if (command === "seek") v.currentTime = seconds;
    const r = v.getBoundingClientRect();
    // Intersect platform masks (e.g. X's rounded player) before checking the viewport.
    let { left, right, top, bottom } = r;
    for (let el: Element | null = v; el;) {
      el = el.parentElement || (el.getRootNode() as ShadowRoot).host;
      if (!el || el === document.body || el === document.documentElement) break;
      const css = getComputedStyle(el);
      const p = el.getBoundingClientRect();
      const x = css.overflowX !== "visible",
        y = css.overflowY !== "visible";
      if (x) {
        left = Math.max(left, p.left);
        right = Math.min(right, p.right);
      }
      if (y) {
        top = Math.max(top, p.top);
        bottom = Math.min(bottom, p.bottom);
      }
    }
    const clipped =
      left < -0.5 ||
      top < -0.5 ||
      right > innerWidth + 0.5 ||
      bottom > innerHeight + 0.5 ||
      right <= left ||
      bottom <= top;
    return {
      time: v.currentTime,
      duration: Number.isFinite(v.duration) ? v.duration : null,
      paused: v.paused,
      ready: v.readyState,
      seeking: v.seeking,
      ended: v.ended,
      error: v.error?.message || null,
      box: [left, top, right - left, bottom - top],
      elementBox: [r.x, r.y, r.width, r.height],
      viewport: [innerWidth, innerHeight],
      clipped,
      center: [Math.round((left + right) / 2), Math.round((top + bottom) / 2)],
      visible: r.width > 0 && r.height > 0,
    };
  }
  return {
    missing: document.body?.innerText.slice(0, 180) || "No video found",
  };
}

export function player(browser: View) {
  const state = (cmd = "", sec = 0) =>
    browser.evaluate<any>(
      "(" + inspect.toString() + ")(" + JSON.stringify(cmd) + "," + sec + ")",
    );
  async function until(test: (s: any) => boolean, why: string) {
    const end = Date.now() + 15000;
    do {
      const s = await state();
      if (s.missing === "Multiple visible video players")
        throw Error(s.missing);
      if (s.error) throw Error(s.error);
      if (test(s)) return s;
      if (
        /blocked by network security|prove your humanity/i.test(s.missing || "")
      )
        throw Error("Reddit blocked this request");
      if (/Page not found/i.test(s.missing || ""))
        throw Error("Post unavailable");
      await Bun.sleep(40);
    } while (Date.now() < end);
    throw Error(why);
  }
  async function play() {
    const s = await state("focus");
    if (s.paused) {
      const button = await browser.evaluate<boolean>(
        "!!document.querySelector('[aria-label^=\"Play Video\"]')",
      );
      if (button) {
        await browser.evaluate('document.querySelector("video").muted=true');
        await browser.click('[aria-label^="Play Video"]');
      } else await state("play");
    }
    const start = (await state()).time;
    await until(
      (v) => !v.paused && v.ready >= 2 && v.time > start + 0.06,
      "Playback did not advance",
    );
  }
  async function seek(t: number) {
    const s = await until((v) => v.ready >= 1, "No metadata");
    if (!Number.isFinite(t) || t < 0 || (s.duration !== null && t > s.duration))
      throw Error("Seek outside video: " + t);
    await state("pause");
    await state("seek", t);
    await until(
      (v) => !v.seeking && v.ready >= 2 && Math.abs(v.time - t) < 0.04,
      "Seek timed out at " + t,
    );
    await Bun.sleep(90);
  }
  async function detect() {
    const samples = await browser.evaluate<number[]>(
      "(" + inspect.toString() + ")('sample',0)",
    );
    const deltas = samples
      .slice(1)
      .map((t, i) => t - samples[i])
      .filter((t) => t > 0)
      .sort((a, b) => a - b);
    const median = deltas[Math.floor(deltas.length / 2)];
    if (
      !median ||
      deltas.filter((d) => Math.abs(d / median - 1) < 0.03).length < 4
    )
      throw Error("Unstable frame timing. Set --source-fps or use --fps");
    return Math.round(1000 / median) / 1000;
  }
  async function capture(checkBox: boolean) {
    for (let attempt = 0; attempt < 4; attempt++) {
      let before = await state();
      if (checkBox && before.clipped) {
        await state("focus");
        await Bun.sleep(60);
        before = await state();
      }
      if (!before.visible) throw Error(before.missing || "Player disappeared");
      if (checkBox && before.clipped)
        throw Error(
          "Player is partly clipped. Remove --crop and --sheet to inspect the viewport.",
        );
      const image = await browser.screenshot({ encoding: "buffer" });
      if (!checkBox) return { image, s: before };
      const after = await state();
      if (
        after.visible &&
        !after.clipped &&
        before.box.every(
          (n: number, i: number) => Math.abs(n - after.box[i]) < 0.5,
        ) &&
        before.viewport.every((n: number, i: number) => n === after.viewport[i])
      )
        return { image, s: before };
      await Bun.sleep(80);
    }
    throw Error(
      "Video moved during capture. Wait for the layout to settle and retry.",
    );
  }
  return { state, until, play, seek, detect, capture };
}
