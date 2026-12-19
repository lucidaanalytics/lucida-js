import { afterEach, describe, expect, it } from "vitest";
import type { Client } from "../src/index.js";
import { start } from "./helpers.js";

let live: Client | undefined;
afterEach(async () => {
  document.body.innerHTML = "";
  await live?.shutdown();
});

function video(html: string, ac: object = {}) {
  document.body.innerHTML = html;
  const s = start({ capturePageview: false, autocapture: ac as never });
  live = s.client;
  const el = document.querySelector("video, audio") as HTMLMediaElement;
  Object.defineProperty(el, "duration", { configurable: true, value: 100 });
  let t = 0;
  Object.defineProperty(el, "currentTime", { configurable: true, get: () => t });
  const at = (sec: number) => ((t = sec), el.dispatchEvent(new Event("timeupdate")));
  const fire = (type: string) => el.dispatchEvent(new Event(type));
  return { ...s, at, fire };
}

const media = (t: { events: () => Array<{ event: string; properties: Record<string, unknown> }> }) =>
  t.events().filter((e) => e.event.startsWith("$media_"));

describe("media engagement", () => {
  it("sends play once, each milestone once and complete, without the query string", async () => {
    const { client, t, at, fire } = video(`<video src="https://cdn.example.com/intro.mp4?token=secret" data-lc-media-title="Intro"></video>`);
    fire("play");
    fire("pause");
    fire("play");
    at(30);
    at(55);
    at(56);
    at(80);
    fire("ended");
    await client.flush();
    const evs = media(t);
    expect(evs.map((e) => [e.event, e.properties.$media_progress])).toEqual([
      ["$media_play", undefined],
      ["$media_pause", undefined],
      ["$media_progress", 25],
      ["$media_progress", 50],
      ["$media_progress", 75],
      ["$media_complete", undefined],
    ]);
    expect(evs[3]!.properties).toMatchObject({ $media_player: "html5", $media_current_time_s: 55, $media_percent: 55, $media_muted: false });
    expect(evs[0]!.properties).toMatchObject({ $media_type: "video", $media_src: "https://cdn.example.com/intro.mp4", $media_title: "Intro", $media_duration: 100 });
    expect(JSON.stringify(evs)).not.toContain("secret");
  });

  it("starts a new playthrough after the end and can be turned off", async () => {
    const a = video(`<audio src="/pod.mp3"></audio>`);
    a.fire("play");
    a.fire("ended");
    a.fire("play");
    await a.client.flush();
    expect(media(a.t).map((e) => e.event)).toEqual(["$media_play", "$media_complete", "$media_play"]);
    expect(media(a.t)[0]!.properties.$media_type).toBe("audio");
    await live?.shutdown();

    const off = video(`<video src="/a.mp4"></video>`, { media: false });
    off.fire("play");
    await off.client.flush();
    expect(media(off.t)).toEqual([]);
  });

  it("sends seeks and the 95% mark, and counts watched seconds (seeks excluded) on $pageleave", async () => {
    const { client, t, at, fire } = video(`<video src="/a.mp4"></video>`);
    fire("play");
    for (let s = 1; s <= 10; s++) at(s);
    at(90);
    fire("seeked");
    at(91);
    at(96);
    client.capture("$pageleave");
    await client.flush();
    const evs = t.events();
    expect(evs.filter((e) => e.event === "$media_seek")).toHaveLength(1);
    expect(evs.some((e) => e.event === "$media_progress" && e.properties.$media_progress === 95)).toBe(true);
    expect(evs.find((e) => e.event === "$pageleave")!.properties.$media_watched_s).toBe(11);
  });

  it("tracks a Vimeo embed when iframes are on, only from the player's origin", async () => {
    document.body.innerHTML = `<iframe src="https://player.vimeo.com/video/42?h=secret"></iframe>`;
    const s = start({ capturePageview: false, autocapture: { media: { iframes: true } } as never });
    live = s.client;
    const win = (document.querySelector("iframe") as HTMLIFrameElement).contentWindow!;
    const send = (data: unknown, origin = "https://player.vimeo.com") =>
      window.dispatchEvent(new MessageEvent("message", { data, origin, source: win }));
    send({ event: "play", data: { seconds: 0, duration: 100 } }, "https://evil.example");
    send(JSON.stringify({ event: "play", data: { seconds: 0, duration: 100 } }));
    send({ event: "timeupdate", data: { seconds: 1, duration: 100 } });
    send({ event: "pause", data: { seconds: 1, duration: 100 } });
    await s.client.flush();
    const evs = media(s.t);
    expect(evs.map((e) => e.event)).toEqual(["$media_play", "$media_pause"]);
    expect(evs[0]!.properties).toMatchObject({ $media_player: "vimeo", $media_src: "https://player.vimeo.com/video/42" });
  });

  it("tracks a YouTube iframe inserted after start (click-to-load) once it loads", async () => {
    document.body.innerHTML = "";
    const s = start({ capturePageview: false, autocapture: { media: { iframes: true } } as never });
    live = s.client;
    const frame = document.createElement("iframe");
    frame.src = "https://www.youtube.com/embed/abc?enablejsapi=1&autoplay=1";
    document.body.appendChild(frame);
    const win = frame.contentWindow!;
    const posted: unknown[] = [];
    win.postMessage = ((m: unknown) => void posted.push(m)) as never;
    frame.dispatchEvent(new Event("load"));
    expect(posted).toEqual([JSON.stringify({ event: "listening", id: 1, channel: "widget" })]);
    const info = { playerState: 1, currentTime: 0, duration: 60, videoData: { title: "Trailer" } };
    window.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ event: "infoDelivery", info }), origin: "https://www.youtube.com", source: win }));
    await s.client.flush();
    const evs = media(s.t);
    expect(evs.map((e) => e.event)).toEqual(["$media_play"]);
    expect(evs[0]!.properties).toMatchObject({ $media_player: "youtube", $media_src: "https://www.youtube.com/embed/abc", $media_title: "Trailer" });
  });
});
