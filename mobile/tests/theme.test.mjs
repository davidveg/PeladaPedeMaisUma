import assert from "node:assert/strict";
import test from "node:test";
import { contrastTextColor } from "../src/team-colors.ts";
import { contrastRatio, createMobilePalette } from "../src/theme.ts";

const identity = {
  appPrimaryColor: "#0B3D2E", appSecondaryColor: "#D9F36B",
  appBackgroundColor: "#F6F4EC", appTextColor: "#17221D",
  teamBlueColor: "#1768E5", teamYellowColor: "#F4BF20",
};

test("o modo escuro deriva a paleta da identidade e preserva a cor de cada time", () => {
  const defaultPalette = createMobilePalette(identity, "dark");
  assert.equal(defaultPalette.blue, identity.teamBlueColor);
  assert.equal(defaultPalette.yellow, identity.teamYellowColor);
  const purple = createMobilePalette({ ...identity, appPrimaryColor: "#440052", appSecondaryColor: "#7CBC1B" }, "dark");
  assert.notEqual(purple.cream, defaultPalette.cream);
  assert.notEqual(purple.header, defaultPalette.header);
  assert.notEqual(purple.primary, defaultPalette.primary);
  const light = createMobilePalette(identity, "light");
  assert.equal(light.cream, identity.appBackgroundColor);
  assert.equal(light.text, identity.appTextColor);
});

test("identidades muito claras ou escuras mantêm os controles e os textos legíveis", () => {
  for (const [primary, accent] of [["#0B3D2E", "#D9F36B"], ["#440052", "#7CBC1B"], ["#FFFFFF", "#FFFFFF"], ["#000000", "#000000"], ["#FFFF00", "#000099"]]) {
    const p = createMobilePalette({ ...identity, appPrimaryColor: primary, appSecondaryColor: accent }, "dark");
    for (const [text, background] of [
      [p.text, p.cream], [p.muted, p.card], [p.green, p.secondary], [p.placeholder, p.input],
      [p.onPrimary, p.primary], [p.selectedText, p.selectedSoft], [p.headerAccent, p.header],
      [p.danger, p.dangerSoft], [p.success, p.successSoft], [p.warning, p.warningSoft],
      [contrastTextColor(p.blue), p.blue], [contrastTextColor(p.yellow), p.yellow],
      [contrastTextColor("#CB003A"), "#CB003A"],
    ]) {
      assert.ok(contrastRatio(text, background) >= 4.5, `${primary}, ${accent}: ${text} on ${background}`);
    }
    assert.ok(contrastRatio(p.outline, p.input) >= 3);
  }
});
