"use client";
import * as C from "@lucida-analytics/next/client";
import * as R from "@lucida-analytics/react";

// Diagnostic: names every export that resolves to undefined in the SSR bundle.
export function Probe() {
  const bad = [...Object.keys(C).filter((k) => (C as Record<string, unknown>)[k] === undefined).map((k) => `next/client.${k}`), ...Object.keys(R).filter((k) => (R as Record<string, unknown>)[k] === undefined).map((k) => `react.${k}`)];
  console.log("[probe] next/client keys:", Object.keys(C).join(","), "| react keys:", Object.keys(R).length, "| undefined:", bad.join(",") || "none");
  return null;
}
