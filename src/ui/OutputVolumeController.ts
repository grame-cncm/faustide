import { GainUI } from "../MeterNode";
import { AudioGraphState } from "../runtime/state/AudioGraphState";
import type { FaustEditorAudioEnv, FaustEditorCompileOptions } from "../runtime/types";

type OutputVolumeControllerOptions = {
    audioEnv: FaustEditorAudioEnv;
    compileOptions: Pick<FaustEditorCompileOptions, "outputVolume">;
    saveEditorParams: () => void;
};

/**
 * Owns the output volume fader in `#output-gain`.
 *
 * AudioEngine builds the output stage (a gain and its meter in front of the
 * destination) without any UI. Once that stage exists, this controller puts a
 * fader on it that stops at 0 dB, starts it at the volume saved in the compile
 * options, and saves the value each time the user sets one. It does not build
 * or rewire audio nodes.
 */
export class OutputVolumeController {
    private readonly audioEnv: FaustEditorAudioEnv;
    private readonly audioState: AudioGraphState;
    private readonly compileOptions: Pick<FaustEditorCompileOptions, "outputVolume">;
    private readonly saveEditorParams: () => void;

    constructor(options: OutputVolumeControllerOptions) {
        this.audioEnv = options.audioEnv;
        this.audioState = new AudioGraphState(options.audioEnv);
        this.compileOptions = options.compileOptions;
        this.saveEditorParams = options.saveEditorParams;
    }

    /**
     * Attaches the fader to the output stage. Does nothing until the stage
     * exists, without a `#output-gain` container, or once a fader is attached.
     */
    attach() {
        const container = $<HTMLDivElement>("#output-gain")[0];
        const { gainOutput, meterOutput } = this.audioEnv;
        if (!container || !gainOutput || this.audioEnv.gainUIOutput) return;
        const saved = this.compileOptions.outputVolume;
        const gainUI = new GainUI(container, meterOutput, gainOutput, {
            faderMax: 0,
            value: Number.isFinite(saved) ? saved : 0
        });
        gainUI.onChange = (value) => {
            this.compileOptions.outputVolume = value;
            this.saveEditorParams();
        };
        this.audioState.setOutputGainUI(gainUI);
    }
}
