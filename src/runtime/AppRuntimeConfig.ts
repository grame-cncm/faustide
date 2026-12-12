type AudioFeatureWindow = Window & typeof globalThis & {
    AudioWorklet?: unknown;
    webkitAudioContext?: typeof AudioContext;
};

export interface AudioFeatureSupport {
    supportAudioWorklet: boolean;
    supportOutputDeviceSelection: boolean;
}

export interface AppRuntimeConfigOptions extends AudioFeatureSupport {
    server: string;
}

/**
 * Default Faust remote compilation service used when the URL does not override it.
 */
export const DEFAULT_FAUST_SERVICE_URL = "https://faustservice.inria.fr";

/**
 * Detects browser audio capabilities that are consumed by the runtime bootstrap.
 *
 * The checks stay in one function so tests can provide a small fake window and
 * `index.ts` does not have to know the exact feature-detection details.
 */
export function detectAudioFeatureSupport(browserWindow: AudioFeatureWindow = window as AudioFeatureWindow): AudioFeatureSupport {
    const audioContext = browserWindow.AudioContext || browserWindow.webkitAudioContext;

    return {
        supportAudioWorklet: !!browserWindow.AudioWorklet,
        // AudioContext.setSinkId (Chromium 110+) picks the output device.
        supportOutputDeviceSelection: !!audioContext && "setSinkId" in audioContext.prototype
    };
}

/**
 * Mutable runtime options shared by the composition root and UI controllers.
 *
 * Most application state belongs to dedicated services/controllers. This class
 * only owns small cross-cutting settings whose values can be changed by more
 * than one controller during startup or URL import.
 */
export class AppRuntimeConfig {
    readonly supportAudioWorklet: boolean;
    private supportOutputDeviceSelection: boolean;
    private server: string;

    constructor(options: AppRuntimeConfigOptions) {
        this.server = options.server;
        this.supportAudioWorklet = options.supportAudioWorklet;
        this.supportOutputDeviceSelection = options.supportOutputDeviceSelection;
    }

    /**
     * Returns the active Faust service URL for export and URL-parameter flows.
     */
    getServer(): string {
        return this.server;
    }

    /**
     * Updates the Faust service URL after URL parameters or export discovery change it.
     */
    setServer(server: string) {
        this.server = server;
    }

    /**
     * Returns whether the output device can currently be chosen.
     */
    getSupportOutputDeviceSelection(): boolean {
        return this.supportOutputDeviceSelection;
    }

    /**
     * Stores the effective output device support after device enumeration
     * probes (no selectable output device turns it off).
     */
    setSupportOutputDeviceSelection(supported: boolean) {
        this.supportOutputDeviceSelection = supported;
    }
}
