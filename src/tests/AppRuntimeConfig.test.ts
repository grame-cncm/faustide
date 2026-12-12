import { describe, expect, it } from "vitest";
import {
    AppRuntimeConfig,
    DEFAULT_FAUST_SERVICE_URL,
    detectAudioFeatureSupport
} from "../runtime/AppRuntimeConfig";

describe("AppRuntimeConfig", () => {
    it("keeps mutable server and output device support values", () => {
        const config = new AppRuntimeConfig({
            server: DEFAULT_FAUST_SERVICE_URL,
            supportAudioWorklet: true,
            supportOutputDeviceSelection: true
        });

        expect(config.supportAudioWorklet).toBe(true);
        expect(config.getServer()).toBe(DEFAULT_FAUST_SERVICE_URL);
        expect(config.getSupportOutputDeviceSelection()).toBe(true);

        config.setServer("https://example.test/faust");
        config.setSupportOutputDeviceSelection(false);

        expect(config.getServer()).toBe("https://example.test/faust");
        expect(config.getSupportOutputDeviceSelection()).toBe(false);
    });

    it("detects audio worklet and output device selection support from a browser window", () => {
        class MockAudioContext {
            setSinkId() {
                return Promise.resolve();
            }
        }
        const browserWindow = {
            AudioContext: MockAudioContext,
            AudioWorklet: function AudioWorklet() {}
        };

        expect(detectAudioFeatureSupport(browserWindow as any)).toEqual({
            supportAudioWorklet: true,
            supportOutputDeviceSelection: true
        });
    });

    it("reports no output device selection without AudioContext.setSinkId", () => {
        class MockAudioContext {}

        expect(detectAudioFeatureSupport({ AudioContext: MockAudioContext } as any)).toEqual({
            supportAudioWorklet: false,
            supportOutputDeviceSelection: false
        });
        expect(detectAudioFeatureSupport({} as any).supportOutputDeviceSelection).toBe(false);
    });
});
