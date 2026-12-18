import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("reordenação de gols acompanha a identidade nos temas claro e escuro", async () => {
  const [theme, web, mobile] = await Promise.all([
    readFile(new URL("../app/experimental-modern-theme.css", import.meta.url), "utf8"),
    readFile(new URL("../app/FootballApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../mobile/src/separation-detail.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(web, /className="career-contribution-summary goal-order-summary">\s*<div className="goal-order-heading"/);
  assert.match(web, /draft && <div className="goal-order-actions"/);
  assert.match(theme, /(?:^|\n)\.career-contribution-summary\.goal-order-summary > :is\(\.goal-order-heading, \.goal-order-actions\) \{[^}]*background: var\(--control-surface[^}]*color: var\(--control-text/);
  assert.match(theme, /\.goal-order-summary :is\(\.goal-blue[^}]*background: color-mix\(in srgb, var\(--control-surface[^}]*var\(--blue/);
  assert.match(theme, /\.goal-order-summary :is\(\.goal-yellow[^}]*background: color-mix\(in srgb, var\(--control-surface[^}]*var\(--yellow/);
  assert.match(theme, /\.goal-order-entry > \.goal-order-buttons[\s\S]*var\(--control-surface/);
  assert.match(web, /section === "result" \? " career-match-result"/);
  assert.match(theme, /\.career-match-card\.confirmed > \.career-score \{[^}]*border: 1px solid var\(--control-line\)[^}]*background: var\(--control-surface\)/);
  assert.match(theme, /\.career-match-card\.confirmed\.career-match-result \{[^}]*grid-template-areas: none/);
  assert.match(theme, /@container match-result \(min-width: 650px\) \{\s*\.career-match-card\.confirmed\.career-match-result > \.career-score \{[^}]*grid-template-columns:/);
  assert.match(mobile, /borderColor: colors\.border[\s\S]*backgroundColor: colors\.secondary/);
});
