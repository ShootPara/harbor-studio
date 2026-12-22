import { describe, expect, it } from "vitest";
import { orderGroups } from "../src/pinned-rows.ts";

describe("pinned dopesheet rows", () => {
  const groups = ["bone:a", "bone:b", "slot:c", "ik:d"].map((key) => ({ key }));
  it("puts pinned groups first, in pin order, then the rest in animation order", () => {
    expect(orderGroups(groups, ["slot:c", "bone:a"]).map((g) => g.key)).toEqual(["slot:c", "bone:a", "bone:b", "ik:d"]);
  });
  it("ignores pins of rows the animation doesn't have", () => {
    expect(orderGroups(groups, ["bone:zz"]).map((g) => g.key)).toEqual(["bone:a", "bone:b", "slot:c", "ik:d"]);
  });
});
