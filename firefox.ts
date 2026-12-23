// WebDriver BiDi adapter for Linux Firefox. A private, disposable profile per run.
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

type Reply = { resolve: (value: any) => void; reject: (error: Error) => void };
export class Firefox {
  private socket?: WebSocket;
  private child?: Bun.Subprocess;
  private profile = "";
  private pending = new Map<number, Reply>();
  private sequence = 0;
  private root = "";
  private stopping?: Promise<void>;
  async start(path: string) {
    this.profile = await mkdtemp(join(tmpdir(), "vidseek-firefox-"));
    this.child = Bun.spawn(
      [
        path,
        "--headless",
        "--no-remote",
        "--profile",
        this.profile,
        "--remote-debugging-port",
        "0",
        "about:blank",
      ],
      { stdin: "ignore", stdout: "ignore", stderr: "ignore" },
    );
    const endpoint = Bun.file(join(this.profile, "WebDriverBiDiServer.json"));
    const until = Date.now() + 12000;
    while (!(await endpoint.exists())) {
      if (this.child.exitCode !== null || Date.now() > until)
        throw Error("Firefox failed to start its local WebDriver endpoint");
      await Bun.sleep(50);
    }
    const { ws_host, ws_port } = await endpoint.json();
    if (ws_host !== "127.0.0.1" || !Number.isInteger(ws_port))
      throw Error("Expected Firefox on loopback");
    const ws = (this.socket = new WebSocket(
      "ws://127.0.0.1:" + ws_port + "/session",
    ));
    ws.onmessage = (event) => {
      const msg = JSON.parse(String(event.data));
      const reply = this.pending.get(msg.id);
      if (!reply) return;
      this.pending.delete(msg.id);
      if (msg.type === "success") reply.resolve(msg.result);
      else reply.reject(Error("Firefox: " + msg.message));
    };
    ws.onclose = () => {
      for (const p of this.pending.values())
        p.reject(Error("Firefox disconnected"));
      this.pending.clear();
    };
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(Error("Firefox connection timed out")),
        5000,
      );
      ws.onopen = () => {
        clearTimeout(timer);
        resolve();
      };
      ws.onerror = () => {
        clearTimeout(timer);
        reject(Error("Could not connect to Firefox"));
      };
    });
    await this.send("session.new", { capabilities: {} });
    this.root = (
      await this.send("browsingContext.getTree", {})
    ).contexts[0].context;
  }
  private send(method: string, params: object): Promise<any> {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(Error(method + " timed out"));
      }, 25000);
      this.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      this.socket!.send(JSON.stringify({ id, method, params }));
    });
  }
  async page() {
    const context =
      this.root ||
      (
        await this.send("browsingContext.create", {
          type: "tab",
          background: false,
        })
      ).context;
    this.root = "";
    const send = (method: string, params: object) =>
      this.send(method, { context, ...params });
    await send("browsingContext.setViewport", {
      viewport: { width: 520, height: 800 },
      devicePixelRatio: 1,
    });
    const evaluate = async <T>(expression: string): Promise<T> => {
      const reply = await this.send("script.evaluate", {
        target: { context },
        expression:
          "Promise.resolve(" +
          expression +
          ").then(v=>JSON.stringify(v??null))",
        awaitPromise: true,
      });
      if (reply.type === "exception")
        throw Error("Player script failed: " + reply.exceptionDetails.text);
      return JSON.parse(reply.result.value);
    };
    return {
      evaluate,
      navigate: async (url: string) => {
        await send("browsingContext.navigate", { url, wait: "interactive" });
      },
      screenshot: async (_options?: { encoding: "buffer" }) =>
        Buffer.from(
          (
            await send("browsingContext.captureScreenshot", {
              origin: "viewport",
            })
          ).data,
          "base64",
        ),
      click: async (target: string | number, y?: number) => {
        const [x, top] =
          typeof target === "number"
            ? [target, y]
            : await evaluate<number[]>(
                "(()=>{const r=document.querySelector(" +
                  JSON.stringify(target) +
                  ").getBoundingClientRect();return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]})()",
              );
        await send("input.performActions", {
          actions: [
            {
              type: "pointer",
              id: "mouse",
              parameters: { pointerType: "mouse" },
              actions: [
                { type: "pointerMove", x, y: top, duration: 0 },
                { type: "pointerDown", button: 0 },
                { type: "pointerUp", button: 0 },
              ],
            },
          ],
        });
      },
      close: async () => {
        await send("browsingContext.close", {}).catch(() => {});
      },
    };
  }
  close() {
    return (this.stopping ??= this.stop());
  }
  private async stop() {
    if (this.socket?.readyState === 1) this.socket.close();
    if (this.child && this.child.exitCode === null) {
      const child = this.child;
      child.kill("SIGTERM");
      const timer = setTimeout(() => child.kill("SIGKILL"), 3500);
      await child.exited;
      clearTimeout(timer);
    }
    if (this.profile)
      await rm(this.profile, { recursive: true, force: true, maxRetries: 3 });
  }
}
