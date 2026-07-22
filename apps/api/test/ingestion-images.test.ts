import { describe, expect, it } from "vitest";
import {
  cropObjectKey,
  parseCropRegions,
  parseScanRotation,
  resolveCropRegion,
} from "../src/ingestion/images";

describe("ingestion image layout", () => {
  it("parses explicit normalized crop regions", () => {
    expect(
      parseCropRegions(
        JSON.stringify([{ itemId: "item-1", left: 0.1, top: 0.2, width: 0.8, height: 0.3 }]),
      ),
    ).toEqual([{ itemId: "item-1", left: 0.1, top: 0.2, width: 0.8, height: 0.3 }]);
  });

  it("rejects regions outside the source image", () => {
    expect(() =>
      parseCropRegions(
        JSON.stringify([{ itemId: "item-1", left: 0.8, top: 0, width: 0.3, height: 0.2 }]),
      ),
    ).toThrow("within the source image");
  });

  it("falls back to deterministic vertical item bands", () => {
    const first = resolveCropRegion("item-1", 0, 3, undefined);
    const second = resolveCropRegion("item-2", 1, 3, undefined);

    expect(first.left).toBe(0.04);
    expect(first.width).toBe(0.92);
    expect(second.top).toBeGreaterThan(first.top + first.height);
    expect(second.top + second.height).toBeLessThanOrEqual(1);
  });

  it("validates rotation and creates stable crop keys", () => {
    expect(parseScanRotation("270")).toBe(270);
    expect(() => parseScanRotation("12")).toThrow("rotation must be");
    expect(cropObjectKey("exam/a", "paper 1", "item:1")).toBe(
      "crops/exam%2Fa/paper%201/item%3A1.webp",
    );
  });
});
