import { afterEach, describe, expect, it } from "vitest";
import type { NoteDraft, PageNote, ToolbarApi } from "../src/toolbar/api.js";
import { noteDraft, notesPanel } from "../src/toolbar/notes-ui.js";

afterEach(() => {
  document.body.innerHTML = "";
});

function fakeApi(existing: PageNote[] = []) {
  const created: NoteDraft[] = [];
  const updates: Array<[string, unknown]> = [];
  const listed: string[] = [];
  const api = {
    listNotes: async (p: string) => (listed.push(p), existing),
    createNote: async (n: NoteDraft) => (created.push(n), { ...n, id: "n1", status: "pending", author: null, assignee: null, screenshot_asset: null, created_at: "" }),
    updateNote: async (id: string, patch: unknown) => (updates.push([id, patch]), null),
    putNoteScreenshot: async () => true,
  } as unknown as ToolbarApi;
  return { api, created, updates, listed };
}

const button = (root: HTMLElement, text: string) => [...root.querySelectorAll("button")].find((b) => b.textContent === text)!;
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("toolbar field notes (LC-EXP-108)", () => {
  it("drafts a note with the stable selector, the path without query string and the viewport", () => {
    document.body.innerHTML = `<button data-testid="buy">Buy</button>`;
    const d = noteDraft(document.querySelector("button")!, "Copy is unclear", ["data-testid"]);
    expect(d).toEqual({ selector: '[data-testid="buy"]', url_path: location.pathname, viewport_w: innerWidth, viewport_h: innerHeight, body: "Copy is unclear" });
  });

  it("pins a note to the picked element and asks for a pick first", async () => {
    document.body.innerHTML = `<button id="buy">Buy</button>`;
    const f = fakeApi();
    let picked: Element | undefined;
    const msgs: string[] = [];
    const p = notesPanel({ api: f.api, attrs: ["data-testid"], picked: () => picked, note: (t) => msgs.push(t) });
    document.body.append(p.node);
    p.node.querySelector("textarea")!.value = "Typo here";
    button(p.node, "Pin note to picked element").click();
    await settle();
    expect(msgs.at(-1)).toBe("Inspect an element first");
    picked = document.getElementById("buy")!;
    button(p.node, "Pin note to picked element").click();
    await settle();
    await settle();
    expect(f.created[0]?.body).toBe("Typo here");
    expect(f.listed).toEqual([location.pathname]);
  });

  it("shows numbered pins for this page and acknowledges a pending note", async () => {
    document.body.innerHTML = `<p id="hero">Hi</p>`;
    const n: PageNote = { id: "a", selector: "p#hero", url_path: "/", viewport_w: 1, viewport_h: 1, body: "Too big", status: "pending", author: null, assignee: null, screenshot_asset: null, created_at: "" };
    const gone: PageNote = { ...n, id: "b", selector: "#missing", status: "resolved", body: "Old" };
    const f = fakeApi([n, gone]);
    const p = notesPanel({ api: f.api, attrs: [], picked: () => undefined, note: () => {} });
    document.body.append(p.node);
    await p.refresh();
    expect(document.querySelectorAll("[data-lc-ignore]")).toHaveLength(1);
    expect(p.node.textContent).toContain("Old (element not on this page)");
    button(p.node, "Acknowledge").click();
    await settle();
    expect(f.updates).toEqual([["a", { status: "acknowledged" }]]);
    p.teardown();
    expect(document.querySelectorAll("[data-lc-ignore]")).toHaveLength(0);
  });
});
