import * as react from "@lucida-analytics/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation.js", () => ({ usePathname: () => "/", useParams: () => ({}) }));

describe("@lucida-analytics/next/client", () => {
  it("re-exports every runtime export of @lucida-analytics/react by name", async () => {
    const client = await import("../src/client.js");
    expect(Object.keys(react).filter((k) => !(k in client))).toEqual([]);
  });
});
