import { beforeEach, describe, expect, it, vi } from "vitest";

// GainUI is replaced by a recorder of its constructor arguments: the fader's
// own behavior is covered by MeterNode.test.ts.
const gainUiInstances: any[] = [];

vi.mock("../MeterNode", () => ({
    GainUI: class GainUI {
        value = 0;
        onChange?: (value: number) => void;

        constructor(container: HTMLDivElement, meterNode: any, gainNode: any, state?: any) {
            gainUiInstances.push({ container, meterNode, gainNode, state, instance: this });
        }
    }
}));

const makeAudioEnv = (): any => ({
    dspConnectedToInput: false,
    dspConnectedToOutput: false,
    inputEnabled: false,
    outputEnabled: false,
    gainOutput: { id: "gain" },
    meterOutput: { id: "meter" }
});

describe("OutputVolumeController", () => {
    beforeEach(() => {
        gainUiInstances.length = 0;
        document.body.innerHTML = "<div id=\"output-gain\"></div>";
    });

    it("attaches one fader, stopping at 0 dB, to the output stage at the saved volume", async () => {
        const { OutputVolumeController } = await import("../ui/OutputVolumeController");
        const audioEnv = makeAudioEnv();
        const controller = new OutputVolumeController({ audioEnv, compileOptions: { outputVolume: -18 }, saveEditorParams: vi.fn() });

        controller.attach();
        controller.attach();

        expect(gainUiInstances).toHaveLength(1);
        expect(gainUiInstances[0]).toMatchObject({
            container: document.getElementById("output-gain"),
            meterNode: audioEnv.meterOutput,
            gainNode: audioEnv.gainOutput,
            state: { faderMax: 0, value: -18 }
        });
        expect(audioEnv.gainUIOutput).toBe(gainUiInstances[0].instance);
    });

    it("saves each value the user sets in the compile options", async () => {
        const { OutputVolumeController } = await import("../ui/OutputVolumeController");
        const audioEnv = makeAudioEnv();
        const compileOptions = { outputVolume: 0 };
        const saveEditorParams = vi.fn();

        new OutputVolumeController({ audioEnv, compileOptions, saveEditorParams }).attach();
        expect(saveEditorParams).not.toHaveBeenCalled();
        audioEnv.gainUIOutput.onChange(-6);

        expect(compileOptions.outputVolume).toBe(-6);
        expect(saveEditorParams).toHaveBeenCalledTimes(1);
    });

    it("starts at 0 dB when the saved volume is not a number", async () => {
        const { OutputVolumeController } = await import("../ui/OutputVolumeController");

        new OutputVolumeController({
            audioEnv: makeAudioEnv(),
            compileOptions: { outputVolume: "loud" as any },
            saveEditorParams: vi.fn()
        }).attach();

        expect(gainUiInstances[0].state).toEqual({ faderMax: 0, value: 0 });
    });

    it("does nothing before the output stage exists or without its container", async () => {
        const { OutputVolumeController } = await import("../ui/OutputVolumeController");
        const audioEnv = makeAudioEnv();
        delete audioEnv.gainOutput;
        const controller = new OutputVolumeController({ audioEnv, compileOptions: { outputVolume: 0 }, saveEditorParams: vi.fn() });

        controller.attach();
        document.body.innerHTML = "";
        audioEnv.gainOutput = { id: "gain" };
        controller.attach();

        expect(gainUiInstances).toHaveLength(0);
        expect(audioEnv.gainUIOutput).toBeUndefined();
    });
});
