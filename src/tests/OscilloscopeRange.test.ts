import { describe, expect, it } from "vitest";
import {
    getOscilloscopeChannelColor,
    resolveOscilloscopeYRange
} from "../scope/OscilloscopeRange";

describe("OscilloscopeRange", () => {
    it("uses white for mono and distinct colors starting with red and yellow for multi-channel", () => {
        expect(getOscilloscopeChannelColor(0, 1)).toBe("#FFFFFF");
        expect(getOscilloscopeChannelColor(0, 2)).toBe("#ff4d4d");
        expect(getOscilloscopeChannelColor(1, 2)).toBe("#ffd93d");
        expect(getOscilloscopeChannelColor(6, 8)).toMatch(/^hsl\(/);
    });

    it("resolves valid custom Y-ranges and scales around midpoint on vertical zoom", () => {
        expect(resolveOscilloscopeYRange(-1, 1)).toEqual({ min: -1, max: 1 });
        expect(resolveOscilloscopeYRange(0, 1)).toEqual({ min: 0, max: 1 });
        expect(resolveOscilloscopeYRange(0, 1, 2)).toEqual({ min: -0.5, max: 1.5 });
        expect(resolveOscilloscopeYRange(1, 0)).toEqual({ min: -1, max: 1 });
        expect(resolveOscilloscopeYRange(Number.NaN, 1)).toEqual({ min: -1, max: 1 });
    });
});
