import { beforeEach, describe, expect, it, vi } from "vitest";
import { AudioOutputController } from "../ui/AudioOutputController";

// AudioOutputController tests use a minimal DOM and audio graph so the DAC
// button behavior can be covered without requiring real audio devices.
describe("AudioOutputController", () => {
    const setupDom = () => {
        document.body.innerHTML = `
            <select id="select-audio-output">
                <option value="-1">Default</option>
                <option value="speaker">Speaker</option>
            </select>
            <button class="btn-dac btn-light"><i class="fa-volume-mute"></i><span>Output is Off</span></button>
        `;
    };

    beforeEach(() => {
        vi.restoreAllMocks();
        setupDom();
    });

    it("does not initialize audio when output device selection is unsupported", async () => {
        const initAudioCtx = vi.fn(async () => ({} as any));
        const setOutputDevice = vi.fn(async () => undefined);
        new AudioOutputController({
            audioEnv: { dspConnectedToInput: false, dspConnectedToOutput: false, inputEnabled: false, outputEnabled: false } as any,
            getSupportOutputDeviceSelection: () => false,
            initAudioCtx,
            setOutputDevice,
            initAnalysersUI: vi.fn(),
            setRecorderSampleRate: vi.fn(),
            showError: vi.fn(),
            saveOutputDevice: vi.fn()
        }).bind();

        $("#select-audio-output").val("speaker").trigger("change");
        await Promise.resolve();

        expect(initAudioCtx).not.toHaveBeenCalled();
        expect(setOutputDevice).not.toHaveBeenCalled();
    });

    const bindSupported = (setOutputDevice: (deviceId: string) => Promise<void>, sinkId = "") => {
        const audioEnv = {
            audioCtx: { sampleRate: 48000, sinkId },
            dspConnectedToInput: false,
            dspConnectedToOutput: false,
            inputEnabled: false,
            outputEnabled: false
        };
        const options = {
            audioEnv: audioEnv as any,
            getSupportOutputDeviceSelection: () => true,
            initAudioCtx: vi.fn(async () => audioEnv as any),
            setOutputDevice,
            initAnalysersUI: vi.fn(),
            setRecorderSampleRate: vi.fn(),
            showError: vi.fn(),
            saveOutputDevice: vi.fn()
        };
        new AudioOutputController(options).bind();
        return options;
    };

    it("leaves the audio context alone until a device is picked", () => {
        const options = bindSupported(vi.fn(async () => undefined));

        expect(options.initAudioCtx).not.toHaveBeenCalled();
        expect(options.setOutputDevice).not.toHaveBeenCalled();
    });

    it("initializes audio and sends the output to the selected device", async () => {
        const options = bindSupported(vi.fn(async () => undefined));

        $("#select-audio-output").val("speaker").trigger("change");
        await vi.waitFor(() => expect(options.setOutputDevice).toHaveBeenCalledWith("speaker"));

        expect(options.initAudioCtx).toHaveBeenCalled();
        expect(options.setRecorderSampleRate).toHaveBeenCalledWith(48000);
        expect(options.showError).not.toHaveBeenCalled();
        expect(options.saveOutputDevice).toHaveBeenCalledWith("speaker");
    });

    it("reports a device the browser refuses", async () => {
        const options = bindSupported(vi.fn(async () => {
            throw new DOMException("Requested device not found", "NotFoundError");
        }));

        $("#select-audio-output").val("speaker").trigger("change");

        await vi.waitFor(() => expect(options.showError).toHaveBeenCalledWith("Cannot play on this output device: Requested device not found"));
    });

    it("puts the selector back on the default device after a refusal", async () => {
        const options = bindSupported(vi.fn(async () => {
            throw new DOMException("Requested device not found", "NotFoundError");
        }));

        $("#select-audio-output").val("speaker").trigger("change");

        await vi.waitFor(() => expect(options.showError).toHaveBeenCalled());
        expect($("#select-audio-output").val()).toBe("-1");
        expect(options.saveOutputDevice).not.toHaveBeenCalled();
    });

    it("puts the selector back on the device in use after a refusal", async () => {
        document.querySelector("#select-audio-output").append(new Option("Headphones", "headphones"));
        const options = bindSupported(vi.fn(async () => {
            throw new DOMException("Requested device not found", "NotFoundError");
        }), "speaker");

        $("#select-audio-output").val("headphones").trigger("change");

        await vi.waitFor(() => expect(options.showError).toHaveBeenCalled());
        expect($("#select-audio-output").val()).toBe("speaker");
    });

    it("disconnects the current DSP from output when DAC is active", async () => {
        const disconnect = vi.fn();
        const audioEnv = {
            dsp: { disconnect },
            destination: {},
            dspConnectedToInput: false,
            dspConnectedToOutput: true,
            inputEnabled: false,
            outputEnabled: true
        };
        new AudioOutputController({
            audioEnv: audioEnv as any,
            getSupportOutputDeviceSelection: () => false,
            initAudioCtx: vi.fn(async () => audioEnv as any),
            setOutputDevice: vi.fn(async () => undefined),
            initAnalysersUI: vi.fn(),
            setRecorderSampleRate: vi.fn(),
            showError: vi.fn(),
            saveOutputDevice: vi.fn()
        }).bind();

        $(".btn-dac").trigger("click");
        await Promise.resolve();

        expect(audioEnv.outputEnabled).toBe(false);
        expect(audioEnv.dspConnectedToOutput).toBe(false);
        expect(disconnect).toHaveBeenCalledWith(audioEnv.destination);
        expect($(".btn-dac").hasClass("btn-light")).toBe(true);
        expect($(".fa-volume-mute").length).toBe(1);
        expect($(".btn-dac span").html()).toBe("Output is Off");
    });

    it("connects an existing DSP when enabling DAC with an active context", async () => {
        const connect = vi.fn();
        const audioEnv = {
            audioCtx: {},
            dsp: { connect },
            destination: {},
            dspConnectedToInput: false,
            dspConnectedToOutput: false,
            inputEnabled: false,
            outputEnabled: false
        };
        const initAudioCtx = vi.fn(async () => audioEnv as any);
        const initAnalysersUI = vi.fn();
        new AudioOutputController({
            audioEnv: audioEnv as any,
            getSupportOutputDeviceSelection: () => false,
            initAudioCtx,
            setOutputDevice: vi.fn(async () => undefined),
            initAnalysersUI,
            setRecorderSampleRate: vi.fn(),
            showError: vi.fn(),
            saveOutputDevice: vi.fn()
        }).bind();

        $(".btn-dac").trigger("click");
        await Promise.resolve();

        expect(audioEnv.outputEnabled).toBe(true);
        expect(audioEnv.dspConnectedToOutput).toBe(true);
        expect(connect).toHaveBeenCalledWith(audioEnv.destination);
        expect(initAudioCtx).not.toHaveBeenCalled();
        expect(initAnalysersUI).not.toHaveBeenCalled();
        expect($(".btn-dac").hasClass("btn-primary")).toBe(true);
        expect($(".fa-volume-up").length).toBe(1);
        expect($(".btn-dac span").html()).toBe("Output is On");
    });

    it("initializes audio and analysers when enabling DAC before the context exists", async () => {
        const audioEnv = {
            dspConnectedToInput: false,
            dspConnectedToOutput: false,
            inputEnabled: false,
            outputEnabled: false
        };
        const initAudioCtx = vi.fn(async () => {
            audioEnv.audioCtx = {} as any;
            return audioEnv as any;
        });
        const initAnalysersUI = vi.fn();
        new AudioOutputController({
            audioEnv: audioEnv as any,
            getSupportOutputDeviceSelection: () => false,
            initAudioCtx,
            setOutputDevice: vi.fn(async () => undefined),
            initAnalysersUI,
            setRecorderSampleRate: vi.fn(),
            showError: vi.fn(),
            saveOutputDevice: vi.fn()
        }).bind();

        $(".btn-dac").trigger("click");
        await Promise.resolve();

        expect(audioEnv.outputEnabled).toBe(true);
        expect(initAudioCtx).toHaveBeenCalled();
        expect(initAnalysersUI).toHaveBeenCalled();
    });
});
