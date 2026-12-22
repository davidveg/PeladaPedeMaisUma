import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import * as jsxRuntime from "react/jsx-runtime";
import ts from "typescript";

test("limpar o mês encerrado mantém o intervalo e permite escolher outro mês", () => {
  const source = readFileSync(new URL("../app/estatisticas/StatisticsApp.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const data = {
    careerHighlights: { history: [{ month: "2026-12" }, { month: "2026-11" }] },
    attendance: [], leaderboard: [], coverage: { matches: 0, matchesWithContributions: 0 },
  };
  const state = [];
  let hook = 0;
  let query;
  const react = {
    useState(initial) {
      const index = hook++;
      if (!(index in state)) state[index] = initial === null ? data : initial;
      return [state[index], value => { state[index] = value; }];
    },
    useMemo: factory => factory(),
    useEffect: (_effect, [value]) => { query = value; },
  };
  const exports = {};
  runInNewContext(outputText, {
    exports, URLSearchParams,
    require: name => name === "react" ? react : name === "react/jsx-runtime" ? jsxRuntime : {},
  });

  function find(tree, predicate) {
    if (Array.isArray(tree)) return tree.map(child => find(child, predicate)).find(Boolean);
    if (!tree || typeof tree !== "object") return undefined;
    return predicate(tree) ? tree : find(tree.props?.children, predicate);
  }
  function render() {
    hook = 0;
    const tree = exports.default();
    return {
      select: find(tree, node => node.type === "select"),
      label: find(tree, node => node.props?.className === "statistics-period-head").props.children[1].props.children,
    };
  }

  render().select.props.onChange({ target: { value: "2026-12" } });
  const december = render();
  assert.equal(december.label, "Dezembro de 2026");
  assert.equal(query, "from=2026-12-01&to=2026-12-31");

  december.select.props.onChange({ target: { value: "" } });
  const cleared = render();
  assert.equal(cleared.select.props.value, "");
  assert.equal(cleared.label, "Intervalo personalizado");
  assert.equal(query, "from=2026-12-01&to=2026-12-31");

  cleared.select.props.onChange({ target: { value: "2026-11" } });
  assert.equal(render().label, "Novembro de 2026");
  assert.equal(query, "from=2026-11-01&to=2026-11-30");
});
