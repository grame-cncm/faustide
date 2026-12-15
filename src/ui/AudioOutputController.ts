import { AudioGraphState } from "../runtime/state/AudioGraphState";
import type { FaustEditorAudioEnv } from "../runtime/types";

type AudioOutputControllerOptions = {
    audioEnv: FaustEditorAudioEnv;
    getSupportOutputDeviceSelection: () => boolean;
    initAudioCtx: () => Promise<FaustEditorAudioEnv>;
    setOutputDevice: (deviceId: string) => Promise<void>;
    initAnalysersUI: () => void;
    setRecorderSampleRate: (sampleRate: number) => void;
    showError: (message: string) => void;
    saveOutputDevice: (deviceId: string) => void;
};

/**
 * Binds audio output device selection and DAC output toggling.
 *
 * The controller keeps the DOM-visible button state in sync with the audio
 * graph, while delegating context creation and analyser initialization to the
 * runtime composition root.
 */
export class AudioOutputController {
    private readonly audioEnv: FaustEditorAudioEnv;
    private readonly audioState: AudioGraphState;
    private readonly getSupportOutputDeviceSelection: () => boolean;
    private readonly initAudioCtx: () => Promise<FaustEditorAudioEnv>;
    private readonly setOutputDevice: (deviceId: string) => Promise<void>;
    private readonly initAnalysersUI: () => void;
    private readonly setRecorderSampleRate: (sampleRate: number) => void;
    private readonly showError: (message: string) => void;
    private readonly saveOutputDevice: (deviceId: string) => void;

    constructor(options: AudioOutputControllerOptions) {
        this.audioEnv = options.audioEnv;
        this.audioState = new AudioGraphState(options.audioEnv);
        this.getSupportOutputDeviceSelection = options.getSupportOutputDeviceSelection;
        this.initAudioCtx = options.initAudioCtx;
        this.setOutputDevice = options.setOutputDevice;
        this.initAnalysersUI = options.initAnalysersUI;
        this.setRecorderSampleRate = options.setRecorderSampleRate;
        this.showError = options.showError;
        this.saveOutputDevice = options.saveOutputDevice;
    }

    /**
     * Binds output device selection and DAC toggle controls. The selector
     * starts on the default device, which the audio context already uses, so
     * nothing is applied until the user picks another one.
     */
    bind() {
        $<HTMLSelectElement>("#select-audio-output")
            .on("change", e => this.selectOutputDevice(e.currentTarget.value));
        $(".btn-dac").on("click", () => this.toggleDac());
    }

    /**
     * Sends the output to the selected device when the browser supports
     * `AudioContext.setSinkId`, and saves it for the next session. A device
     * the browser refuses is reported, and the selector goes back to the
     * device the output still plays on.
     */
    private async selectOutputDevice(id: string) {
        if (!this.getSupportOutputDeviceSelection()) return;
        await this.initAudioCtx();
        this.setRecorderSampleRate(this.audioEnv.audioCtx.sampleRate);
        try {
            await this.setOutputDevice(id);
            this.saveOutputDevice(id);
        } catch (e) {
            this.showError(`Cannot play on this output device: ${(e as Error).message}`);
            this.showCurrentDevice();
        }
    }

    /**
     * Selects the device the audio context plays on, without applying it. An
     * empty `sinkId` is the default device, which Chromium lists first.
     */
    private showCurrentDevice() {
        const { sinkId } = this.audioEnv.audioCtx as AudioContext & { sinkId?: string };
        const $select = $<HTMLSelectElement>("#select-audio-output");
        $select.val(sinkId || $select.children("option").first().val());
    }

    /**
     * Switches the DSP output connection on or off.
     */
    private async toggleDac() {
        if (this.audioEnv.outputEnabled) {
            this.disableOutput();
        } else {
            await this.enableOutput();
        }
    }

    /**
     * Disconnects the DSP from the audio destination and updates button state.
     */
    private disableOutput() {
        this.audioState.setOutputEnabled(false);
        this.audioState.disconnectFromOutput();
        $(".btn-dac").removeClass("btn-primary").addClass("btn-light").children("span").html("Output is Off");
        $(".fa-volume-up").removeClass("fa-volume-up").addClass("fa-volume-mute");
    }

    /**
     * Ensures audio is initialized, connects DSP output, and updates UI state.
     */
    private async enableOutput() {
        this.audioState.setOutputEnabled(true);
        if (!this.audioEnv.audioCtx) {
            await this.initAudioCtx();
            this.initAnalysersUI();
        } else if (this.audioEnv.dsp) {
            this.audioState.connectToOutput(this.audioEnv.dsp);
        }
        $(".btn-dac").removeClass("btn-light").addClass("btn-primary").children("span").html("Output is On");
        $(".fa-volume-mute").removeClass("fa-volume-mute").addClass("fa-volume-up");
    }
}
