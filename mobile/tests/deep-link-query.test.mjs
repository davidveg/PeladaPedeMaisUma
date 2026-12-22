import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const requireFromRouter = createRequire(require.resolve("expo-router/package.json"));
const queryString = requireFromRouter("query-string");

test("o Expo Router lê e grava parâmetros de links do app", () => {
  const params = { id: "42", nome: "João & Maria" };
  const url = `peladapedemaisuma://partida?${queryString.stringify(params)}`;

  assert.match(url, /nome=Jo%C3%A3o%20%26%20Maria/);
  assert.deepEqual({ ...queryString.parseUrl(url).query }, params);
});
