import type { View } from "./browser";
// Local-only image rendering for vidseek. No page scripts or network. 2026-12-24.
import { join } from "node:path";
type Frame = { time: number; box: number[]; viewport: number[] };
export class Sheets {
  private size = 0;
  private pageNumber = 0;
  constructor(
    private dir: string,
    private sheet: boolean,
    private crop: boolean,
    private emit: (row: Record<string, any>) => void,
    private page: View,
  ) {}
  async init() {
    await this.page.navigate("about:blank");
  }
  async add(buffer: Buffer, frame: Frame, path: string) {
    const item = {
      ...frame,
      src: "data:image/png;base64," + buffer.toString("base64"),
      index: this.size,
      crop: this.crop,
      sheet: this.sheet,
    };
    const result = await this.page.evaluate<string>(
      "(" + draw.toString() + ")(" + JSON.stringify(item) + ")",
    );
    if (this.crop)
      await Bun.write(path, Buffer.from(result.split(",")[1], "base64"));
    if (this.sheet && ++this.size === 12) await this.flush();
  }
  async flush() {
    if (!this.size) return;
    const url = await this.page.evaluate<string>(
      'document.querySelector("canvas").toDataURL("image/jpeg",.92)',
    );
    const path = join(
      this.dir,
      "sheet-" + String(++this.pageNumber).padStart(3, "0") + ".jpg",
    );
    await Bun.write(path, Buffer.from(url.split(",")[1], "base64"));
    this.emit({ action: "sheet", path, count: this.size });
    this.size = 0;
  }
  close() {
    this.page.close();
  }
}
async function draw({
  src,
  time,
  box,
  viewport,
  index,
  crop,
  sheet,
}: Frame & { src: string; index: number; crop: boolean; sheet: boolean }) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const sx = img.width / viewport[0],
    sy = img.height / viewport[1];
  const x = Math.max(0, Math.round(box[0] * sx)),
    y = Math.max(0, Math.round(box[1] * sy));
  const w = Math.min(img.width, Math.round((box[0] + box[2]) * sx)) - x;
  const h = Math.min(img.height, Math.round((box[1] + box[3]) * sy)) - y;
  if (w <= 0 || h <= 0) throw Error("Video has no visible pixels");
  if (sheet) {
    let c = document.querySelector("canvas");
    if (index === 0) {
      c = document.createElement("canvas");
      c.width = 1200;
      c.height = 1024;
      document.body.replaceChildren(c);
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#12161b";
      ctx.fillRect(0, 0, c.width, c.height);
    }
    const ctx = c!.getContext("2d")!;
    const scale = Math.min(394 / w, 220 / h),
      left = (index % 3) * 400,
      top = Math.floor(index / 3) * 256;
    ctx.drawImage(
      img,
      x,
      y,
      w,
      h,
      left + 200 - (w * scale) / 2,
      top + 112 - (h * scale) / 2,
      w * scale,
      h * scale,
    );
    ctx.fillStyle = "white";
    ctx.font = "bold 17px monospace";
    ctx.fillText(time.toFixed(3) + " s", left + 10, top + 245);
  }
  if (!crop) return "";
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  c.getContext("2d")!.drawImage(img, x, y, w, h, 0, 0, w, h);
  return c.toDataURL();
}
