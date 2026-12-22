import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import * as jsxRuntime from "react/jsx-runtime";
import ts from "typescript";
import * as theme from "../src/theme.ts";

const source = await readFile(new URL("../app/(app)/hall-of-fame.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
});

const mvp = {
  id: "ana", player: { id: "ana", displayName: "Ana" }, title: "Lenda da Temporada",
  inductedSeason: 1, mvpSeason: 1, reason: "Liderou a premiação anual.",
  badges: ["Campeão anual"], totals: { games: 8, wins: 6, goals: 5, assists: 2 },
};
const leader = {
  ...mvp, id: "bia", player: { id: "bia", displayName: "Bia" }, title: "Destaque da Temporada",
  mvpSeason: undefined, reason: "", badges: [],
  seasonAwards: [
    { kind: "goals", seasonNumber: 1, label: "Artilheiro da temporada 1 · 7 gols" },
    { kind: "assists", seasonNumber: 1, label: "Garçom da temporada 1 · 9 assistências" },
  ],
};

function renderGallery(width, fontScale, entries = [mvp, leader]) {
  const exports = {}, navigation = [];
  const fixture = { featured: entries, classes: [], records: [], moments: [], summary: {}, availableSeasons: [] };
  const imports = {
    react: { useState: initial => [initial === 0 ? width : initial, () => {}], useMemo: fn => fn() },
    "react/jsx-runtime": jsxRuntime,
    "react-native": {
      View: "View", Text: "Text", Pressable: "Pressable", ScrollView: "ScrollView", RefreshControl: "RefreshControl",
      StyleSheet: { create: value => value }, useWindowDimensions: () => ({ fontScale }),
    },
    "@expo/vector-icons/Ionicons": "Icon",
    "@tanstack/react-query": { useQuery: () => ({ data: fixture }) },
    "expo-router": { useRouter: () => ({ push: route => navigation.push(route) }) },
    "@/api": {},
    "@/branding": {
      useMobileBranding: () => ({ palette: theme.colors }),
      useThemedStyles: create => create(theme.colors, "light"),
      useThemeColors: () => theme.colors,
    },
    "@/components": { Screen: "Screen", Header: "Header", Button: "Button", EmptyState: "EmptyState" },
    "@/theme": theme,
    "@/achievement-badge": {},
    "@/collective-badge": {},
    "@/hall-record-badge": {},
    "@/player-photo-url": { mobilePlayerPhotoUrl: () => null },
  };
  runInNewContext(outputText, { exports, require: name => imports[name] });
  function expand(element) {
    if (Array.isArray(element)) return element.flatMap(expand);
    if (!element || typeof element !== "object") return [];
    if (typeof element.type === "function") return expand(element.type(element.props));
    return [element, ...expand(element.props.children)];
  }
  return { nodes: expand(exports.default()), navigation };
}

const style = node => Object.assign({}, ...[node.props.style].flat().filter(Boolean));
const cards = nodes => nodes.filter(node => style(node).borderRadius === 18);
const text = node => [node.props.children].flat().join("");

test("galeria usa colunas de mesma largura em telas largas e empilha com fonte ampliada", () => {
  for (const [width, scale, expectedWidth] of [[840, 1, 413], [360, 1, undefined], [840, 1.4, undefined]]) {
    const { nodes } = renderGallery(width, scale);
    const grid = nodes.find(node => node.props.onLayout);
    assert.equal(style(grid).flexDirection, expectedWidth ? "row" : undefined);
    assert.deepEqual(cards(nodes).map(card => style(card).width), [expectedWidth, expectedWidth]);
  }
  const { nodes } = renderGallery(840, 1, [mvp]);
  assert.equal(style(cards(nodes)[0]).width, undefined);
});

test("MVP mantém o dourado, demais selos usam outro destaque e o link abre a trajetória correta", () => {
  const { nodes, navigation } = renderGallery(360, 1);
  const [mvpCard, awardCard] = cards(nodes);
  assert.equal(style(mvpCard).borderColor, "#e3b74d");
  assert.notEqual(style(awardCard).borderColor, "#e3b74d");
  const labels = nodes.filter(node => node.type === "Text");
  assert.ok(labels.some(node => text(node) === "★ MVP da temporada 1" && style(node).backgroundColor === "#e3b74d"));
  assert.ok(labels.some(node => text(node) === "Artilheiro da temporada 1 · 7 gols"));
  assert.ok(labels.some(node => text(node) === "Garçom da temporada 1 · 9 assistências"));
  assert.ok(!labels.some(node => text(node) === "Campeão anual"));
  nodes.find(node => node.props.accessibilityLabel === "Ver trajetória de Bia").props.onPress();
  assert.equal(navigation[0].pathname, "/advanced-statistics");
  assert.equal(navigation[0].params.player, "bia");
});
