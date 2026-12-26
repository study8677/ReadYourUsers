import { expect, it } from "vitest";
import { ui } from "../../src/site/i18n.js";

it("keeps all UI translations non-empty with identical placeholder sets", () => {
  expect(Object.keys(ui.zh).sort()).toEqual(Object.keys(ui.en).sort());
  const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
  for (const key of Object.keys(ui.en) as (keyof typeof ui.en)[]) {
    expect(ui.zh[key].trim(), key).not.toBe("");
    expect(ui.en[key].trim(), key).not.toBe("");
    expect(placeholders(ui.zh[key]), key).toEqual(placeholders(ui.en[key]));
  }
});
