import { beforeEach, describe, expect, it, vi } from "vitest";

// Characterizes the extracted base audio graph without touching the real
// browser audio stack. The mocks mirror only the Web Audio methods that the
// runtime service owns.
const createMeterNode = vi.fn(() => ({ connect: vi.fn() }));
const gainUiInstances: any[] = [];

vi.mock("../MeterNode", () => ({
    createMeterNode,
    GainUI: class GainUI {
        value = 0;
        channels = 2;

        constructor(container: HTMLDivElement, meterNode: any, gainNode: any) {
            gainUiInstances.push({ container, meterNode, gainNode, instance: this });
        }
    }
}));

class AudioNodeMock {
    channelCount = 0;
    maxChannelCount = 2;
    channelInterpretation = "speakers";
    connect = vi.fn(() => this);
    disconnect = vi.fn();
}

class AudioContextMock {
    state: AudioContextState = "suspended";
    destination = new AudioNodeMock();
    listeners: { [type: string]: () => void } = {};
    createGain = vi.fn(() => new AudioNodeMock());
    createChannelSplitter = vi.fn(() => new AudioNodeMock());
    createAnalyser = vi.fn(() => new AudioNodeMock());
    createMediaElementSource = vi.fn(() => new AudioNodeMock());
    createMediaStreamSource = vi.fn(() => new AudioNodeMock());
    addEventListener = vi.fn((type: string, listener: () => void) => {
        this.listeners[type] = listener;
    });
    resume = vi.fn(async () => {
        this.state = "running";
    });
}

describe("AudioEngine", () => {
    beforeEach(() => {
        createMeterNode.mockClear();
        gainUiInstances.length = 0;
    });

    it("creates the base audio graph and destination once", async () => {
        const { AudioEngine } = await import("../runtime/AudioEngine");
        const env = {
            dspConnectedToInput: false,
            dspConnectedToOutput: false,
            inputEnabled: false,
            outputEnabled: false
        };
        const context = new AudioContextMock();
        const AudioContextConstructor = vi.fn(function AudioContext() {
            return context;
        });
        (window as any).AudioContext = AudioContextConstructor;
        (window as any).webkitAudioContext = undefined;
        const unlockTarget = { add: vi.fn(), remove: vi.fn() };
        const onStateChange = vi.fn();

        const engine = new AudioEngine({
            env: env as any,
            gainContainer: document.createElement("div"),
            unlockTarget,
            onStateChange
        });

        await engine.initialize();
        context.listeners.statechange();
        await engine.initialize();

        expect(AudioContextConstructor).toHaveBeenCalledTimes(1);
        expect(context.resume).toHaveBeenCalledTimes(1);
        expect(createMeterNode).toHaveBeenCalledTimes(1);
        expect(gainUiInstances).toHaveLength(1);
        expect(env.outputEnabled).toBe(true);
        expect(env.destination).toBe(context.destination);
        expect(env.destination.channelInterpretation).toBe("discrete");
        expect(unlockTarget.add).toHaveBeenCalledTimes(1);
        expect(onStateChange).toHaveBeenCalledWith("running");
    });

    it("sends the output to another device and opens all of its channels", async () => {
        const { AudioEngine } = await import("../runtime/AudioEngine");
        const env: Record<string, unknown> = {
            dspConnectedToInput: false,
            dspConnectedToOutput: false,
            inputEnabled: false,
            outputEnabled: false
        };
        const context = new AudioContextMock();
        const setSinkId = vi.fn(async () => {
            context.destination.maxChannelCount = 8;
        });
        Object.assign(context, { setSinkId });
        (window as any).AudioContext = vi.fn(function AudioContext() {
            return context;
        });
        (window as any).webkitAudioContext = undefined;
        const engine = new AudioEngine({ env: env as any, gainContainer: document.createElement("div") });

        await engine.initialize();
        await engine.setOutputDevice("usb-interface");

        expect(setSinkId).toHaveBeenCalledWith("usb-interface");
        expect(env.destination).toBe(context.destination);
        expect(context.destination.channelCount).toBe(8);
    });

    const createSinkEngine = async (savedDevice: string | undefined, setSinkId?: (sinkId: string) => Promise<void>) => {
        const { AudioEngine } = await import("../runtime/AudioEngine");
        const env: Record<string, unknown> = {
            dspConnectedToInput: false,
            dspConnectedToOutput: false,
            inputEnabled: false,
            outputEnabled: false
        };
        const context = new AudioContextMock();
        if (setSinkId) Object.assign(context, { setSinkId });
        (window as any).AudioContext = vi.fn(function AudioContext() {
            return context;
        });
        (window as any).webkitAudioContext = undefined;
        const engine = new AudioEngine({
            env: env as any,
            gainContainer: document.createElement("div"),
            getOutputDevice: () => savedDevice
        });
        return { engine, env, context };
    };

    it("moves a new context to the saved output device once the destination is set up", async () => {
        const destinations: unknown[] = [];
        const setSinkId = vi.fn(async () => {
            destinations.push(env.destination);
            context.destination.maxChannelCount = 8;
        });
        const { engine, env, context } = await createSinkEngine("usb-interface", setSinkId);

        await engine.initialize();
        await engine.initialize();

        expect(setSinkId).toHaveBeenCalledTimes(1);
        expect(setSinkId).toHaveBeenCalledWith("usb-interface");
        expect(destinations).toEqual([context.destination]);
        expect(context.destination.channelCount).toBe(8);
    });

    it("stays on the default device when the saved one is refused", async () => {
        const setSinkId = vi.fn(async () => {
            throw new DOMException("Requested device not found", "NotFoundError");
        });
        const { engine, env } = await createSinkEngine("unplugged", setSinkId);

        await expect(engine.initialize()).resolves.toBe(env);
        expect(setSinkId).toHaveBeenCalledWith("unplugged");
    });

    it("does not pick a device without a saved one or without setSinkId", async () => {
        const setSinkId = vi.fn(async () => undefined);
        const { engine } = await createSinkEngine(undefined, setSinkId);
        await engine.initialize();
        expect(setSinkId).not.toHaveBeenCalled();

        const { engine: unsupported } = await createSinkEngine("usb-interface");
        await expect(unsupported.initialize()).resolves.toBeDefined();
    });

    it("caches media element and device input sources", async () => {
        const { AudioEngine } = await import("../runtime/AudioEngine");
        const env = {
            dspConnectedToInput: false,
            dspConnectedToOutput: false,
            inputEnabled: false,
            outputEnabled: false
        };
        const context = new AudioContextMock();
        const AudioContextConstructor = vi.fn(function AudioContext() {
            return context;
        });
        (window as any).AudioContext = AudioContextConstructor;
        (window as any).webkitAudioContext = undefined;
        const mediaElement = document.createElement("audio");
        const stream = {} as MediaStream;
        const getUserMedia = vi.fn(async () => stream);
        Object.assign(navigator, {
            mediaDevices: { getUserMedia }
        });

        const engine = new AudioEngine({
            env: env as any,
            gainContainer: document.createElement("div"),
            mediaElementProvider: () => mediaElement
        });

        await engine.initialize("-1");
        await engine.initialize("device-a");
        await engine.initialize("device-a");

        expect(context.createMediaElementSource).toHaveBeenCalledWith(mediaElement);
        expect(getUserMedia).toHaveBeenCalledTimes(1);
        expect(getUserMedia).toHaveBeenCalledWith({ audio: { deviceId: "device-a", echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
        expect(context.createMediaStreamSource).toHaveBeenCalledWith(stream);
    });
});
