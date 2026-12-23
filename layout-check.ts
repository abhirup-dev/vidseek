// bun layout-check.ts [firefox|chromium|auto] — offline, pixel-based crop checks.
import { Browser } from "./browser";
import { player } from "./player";
import { Sheets } from "./sheets";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const browser = new Browser("https://platform.twitter.com/", Bun.argv[2]);
const dir = await mkdtemp(join(tmpdir(), "ew-layout-"));
try {
  const canvas = await browser.page();
  const sheets = new Sheets(dir, false, true, () => {}, canvas);
  await sheets.init();
  const view = await browser.page();
  await view.navigate("about:blank");
  await browser.sizePlayer(view);
  const p = player(view);
  const path = join(dir, "test.png");
  let count = 0;
  for (const shadow of [false, true])
    for (const [w, h] of [
      [392, 220],
      [240, 420],
      [310, 310],
    ]) {
      await view.evaluate(`(()=>{
 document.body.style="margin:0;background:#ff0000";
 document.body.innerHTML='<video hidden></video><section></section>';
 const host=document.querySelector('section');
 const root=${shadow} ? host.attachShadow({mode:"open"}):host;
 root.innerHTML='<div style="height:50px;overflow:hidden">'+('Post content '.repeat(420))+'</div><button>Show more</button><video style="display:block;margin-left:24px;width:${w}px;height:${h}px;background:#00ff00"></video>';
 root.querySelector('button').onclick=()=>{const d=root.querySelector('div');d.style.height=d.style.height==="50px"?"1100px":"50px"};
 return true})()`);
      for (const step of ["collapsed", "expanded", "collapsed"]) {
        const { image, s } = await p.capture(true);
        assert.deepEqual(s.box.slice(2), [w, h]);
        const normalized = await new Bun.Image(image)
          .resize(520, 800)
          .png()
          .buffer();
        await sheets.add(normalized, s, path);
        const data = await Bun.file(path).arrayBuffer();
        const pixels = await canvas.evaluate<number[]>(
          `(async()=>{const img=new Image();img.src="data:image/png;base64,${Buffer.from(data).toString("base64")}";await img.decode();const c=document.createElement("canvas");c.width=img.width;c.height=img.height;const g=c.getContext("2d");g.drawImage(img,0,0);const d=g.getImageData(0,0,c.width,c.height).data;let green=0;for(let i=0;i<d.length;i+=4)if(d[i+1]>210&&d[i]<65)green++;return [c.width,c.height,green]})()`,
        );
        assert.deepEqual(pixels.slice(0, 2), [w, h]);
        assert(
          pixels[2] > 0.98 * w * h,
          JSON.stringify({ shadow, step, w, h, pixels, s }),
        );
        count++;
        await view.evaluate(
          `(document.querySelector('section').shadowRoot||document).querySelector('button').click()`,
        );
      }
    }
  await view.evaluate(
    "document.body.innerHTML='<video style=\"height:1100px;width:200px\"></video>'",
  );
  await assert.rejects(p.capture(true), /clipped/);
  await view.evaluate(
    "document.body.innerHTML='<video></video><video></video>'",
  );
  await assert.rejects(p.capture(true), /Multiple visible/);
  console.log(
    browser.name,
    count,
    "verified crops, clipped and ambiguous players rejected",
  );
  await view.close();
  await canvas.close();
} finally {
  await browser.close();
  await rm(dir, { recursive: true, force: true });
}
