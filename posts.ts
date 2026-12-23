import type { Browser, View } from "./browser";
// Normalize public post links before loading an official embed. 2026-12-24.
export function embed(input: string) {
  const u = URL.parse(input);
  if (u?.protocol === "https:" && !u.username && !u.password && !u.port) {
    const host = u.hostname.replace(/^(www|mobile|old|new|m|embed)\./, "");
    const id = u.pathname.match(
      /^\/(?:[^/]+|i\/web)\/status\/(\d+)(?:\/|$)/,
    )?.[1];
    if (["x.com", "twitter.com"].includes(host) && id)
      return (
        "https://platform.twitter.com/embed/Tweet.html?id=" +
        id +
        "&theme=light&dnt=true&embedId=x-" +
        id
      );
    const path = u.pathname.match(
      /^\/r\/\w+\/comments\/[a-z0-9]+(?=\/|$)/i,
    )?.[0];
    if (host === "reddit.com" && path)
      return (
        "https://embed.reddit.com" +
        path +
        "/?embed=true&theme=light&showmedia=true"
      );
    if (
      (host === "redd.it" && /^\/[a-z0-9]+\/?$/i.test(u.pathname)) ||
      (host === "reddit.com" &&
        /^\/(?:r\/\w+\/s\/\w+|comments\/\w+)\/?$/.test(u.pathname))
    )
      return u.origin + u.pathname;
  }
  throw Error("Expected an HTTPS X status, Reddit post or redd.it link");
}
export async function navigate(view: View, url: string, driver: Browser) {
  if (
    !url.startsWith("https://embed.reddit.com/") &&
    !url.startsWith("https://platform.twitter.com/")
  ) {
    const resolver = await driver.page();
    try {
      await resolver.navigate(url).catch((e) => {
        if (!String(e).includes("-999")) throw e;
      });
      let path = "";
      for (let attempt = 0; attempt < 40; attempt++) {
        path = await resolver.evaluate<string>(
          'document.querySelector("shreddit-post")?.getAttribute("permalink") || location.pathname',
        );
        if (/^\/r\/\w+\/comments\//.test(path)) break;
        await Bun.sleep(150);
      }
      if (!/^\/r\/\w+\/comments\//.test(path))
        throw Error(
          "Could not resolve Reddit short link. Use the full /r/.../comments/... URL",
        );
      url = embed("https://www.reddit.com" + path);
    } finally {
      await resolver.close();
    }
  }
  await view.navigate(url);
}
