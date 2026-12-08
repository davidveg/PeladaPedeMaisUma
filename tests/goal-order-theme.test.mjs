import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("reordenação de gols acompanha a identidade nos temas claro e escuro", async () => {
  const [theme, mobile] = await Promise.all([
    readFile(new URL("../app/experimental-modern-theme.css", import.meta.url), "utf8"),
    readFile(new URL("../mobile/src/separation-detail.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(theme, /\.app-shell \.career-contribution-summary > header\.goal-order-heading,[\s\S]*background: var\(--control-surface/);
  assert.match(theme, /\.app-shell \.career-contribution-summary :is\(\.goal-blue[\s\S]*var\(--control-surface[\s\S]*var\(--blue/);
  assert.match(theme, /\.app-shell \.career-contribution-summary :is\(\.goal-yellow[\s\S]*var\(--control-surface[\s\S]*var\(--yellow/);
  assert.match(theme, /\.goal-order-entry > \.goal-order-buttons[\s\S]*var\(--control-surface/);
  assert.match(mobile, /borderColor: colors\.border[\s\S]*backgroundColor: colors\.secondary/);
});
