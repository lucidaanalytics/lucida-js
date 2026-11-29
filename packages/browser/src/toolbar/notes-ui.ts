import type { NoteDraft, PageNote, ToolbarApi } from "./api.js";
import { btn, el, labelled, pageBox } from "./dom.js";
import { stableSelector } from "./guide-draft.js";
import { captureElement } from "./screenshot.js";

const STATUS_COLOR: Record<PageNote["status"], string> = { pending: "#fb3", acknowledged: "#4af", resolved: "#5d5", dismissed: "#999" };

/** The note a picked element suggests: its stable selector, this page's path (never the query string) and viewport. */
export function noteDraft(target: Element, body: string, attrs: readonly string[], path = location.pathname): NoteDraft {
  return { selector: stableSelector(target, attrs), url_path: path, viewport_w: innerWidth, viewport_h: innerHeight, body };
}

interface Opts {
  api: ToolbarApi;
  attrs: readonly string[];
  picked: () => Element | undefined;
  note: (t: string) => void;
}

/**
 * Field notes (LC-EXP-108): pin a team note to the inspected element (with its element screenshot), and show the
 * notes of this page as numbered boxes coloured by status. Notes are listed and worked through in the web app.
 */
export function notesPanel(o: Opts): { node: HTMLElement; teardown: () => void; refresh: () => Promise<void> } {
  const node = el("div");
  const body = el("textarea", undefined, "font:12px system-ui;width:220px;height:48px");
  body.placeholder = "What should the team know about this element?";
  const list = el("ol", undefined, "margin:4px 0;padding-left:18px");
  let boxes: HTMLElement[] = [];
  const clear = (): void => {
    for (const b of boxes) b.remove();
    boxes = [];
  };

  const refresh = async (): Promise<void> => {
    clear();
    const notes = await o.api.listNotes(location.pathname);
    list.replaceChildren(
      ...notes.map((n, i) => {
        let target: Element | null = null;
        try {
          target = document.querySelector(n.selector);
        } catch {
          /* a selector this browser cannot parse: listed without a pin */
        }
        if (target && !target.closest("[data-lc-ignore]")) {
          const b = pageBox(target.getBoundingClientRect(), `${i + 1} ${n.status}`, STATUS_COLOR[n.status]);
          document.body.append(b);
          boxes.push(b);
        }
        const li = el("li", `${n.body}${target ? "" : " (element not on this page)"}`);
        if (n.status === "pending") li.append(" ", btn("Acknowledge", () => void o.api.updateNote(n.id, { status: "acknowledged" }).then(() => refresh())));
        return li;
      }),
    );
    if (!notes.length) list.replaceChildren(el("li", "No notes on this page"));
  };

  const pin = async (): Promise<void> => {
    const target = o.picked();
    const text = body.value.trim();
    if (!target) return o.note("Inspect an element first");
    if (!text) return o.note("Write the note first");
    const saved = await o.api.createNote(noteDraft(target, text, o.attrs));
    if (!saved) return o.note("Note not saved: it needs the notes:write toolbar scope");
    body.value = "";
    const png = await captureElement(target);
    o.note(png && !(await o.api.putNoteScreenshot(saved.id, png)) ? "Note pinned, screenshot not stored" : "Note pinned");
    await refresh();
  };

  node.append(labelled("Note", body), btn("Pin note to picked element", () => void pin()), btn("Show notes on this page", () => void refresh()), list);
  return { node, teardown: clear, refresh };
}
