import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GAME_ACCENT_PALETTE, normalizeGameAccent, readGameAccent } from "./theme.ts";

describe("readGameAccent", () => {
  it("returns null and empty style when no accentColor is set", () => {
    const accent = readGameAccent({});
    assert.equal(accent.color, null);
    assert.deepEqual(accent.style, {});
  });

  it("rejects invalid color strings", () => {
    for (const accentColor of ["", "rouge", "rgb(1,2,3)", "#12", "#12345", "F59E0B"]) {
      assert.equal(normalizeGameAccent(accentColor), null, accentColor);
      assert.equal(readGameAccent({ accentColor }).color, null, accentColor);
    }
  });

  it("normalizes 3-digit and 6-digit hex colors", () => {
    assert.equal(readGameAccent({ accentColor: "#FA0" }).color, "#ffaa00");
    assert.equal(readGameAccent({ accentColor: " #F59E0B " }).color, "#f59e0b");
  });

  it("chooses dark foreground for bright accents and light foreground for dark accents", () => {
    const bright = readGameAccent({ accentColor: "#F59E0B" }).style as Record<string, string>;
    const dark = readGameAccent({ accentColor: "#1E3A8A" }).style as Record<string, string>;

    assert.equal(bright["--game-accent"], "#f59e0b");
    assert.equal(bright["--game-accent-foreground"], "oklch(0.16 0.02 80)");
    assert.equal(dark["--game-accent-foreground"], "oklch(0.99 0 0)");
  });

  it("validates every curated palette swatch", () => {
    for (const swatch of GAME_ACCENT_PALETTE) {
      const accent = readGameAccent({ accentColor: swatch.color });
      assert.equal(accent.color, swatch.color.toLowerCase());
    }
  });
});
