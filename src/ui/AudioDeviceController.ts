type AudioDeviceControllerOptions = {
    mediaDevices?: MediaDevices;
    getSupportOutputDeviceSelection: () => boolean;
    setSupportOutputDeviceSelection: (supported: boolean) => void;
};

/**
 * Owns audio device discovery and select-option synchronization.
 *
 * Browser permission prompts and devicechange events are kept here so the
 * composition root only provides the output device selection capability flag.
 */
export class AudioDeviceController {
    private readonly mediaDevices?: MediaDevices;
    private readonly getSupportOutputDeviceSelection: () => boolean;
    private readonly setSupportOutputDeviceSelection: (supported: boolean) => void;

    constructor(options: AudioDeviceControllerOptions) {
        this.mediaDevices = options.mediaDevices;
        this.getSupportOutputDeviceSelection = options.getSupportOutputDeviceSelection;
        this.setSupportOutputDeviceSelection = options.setSupportOutputDeviceSelection;
    }

    /**
     * Requests device permission, populates selectors, and subscribes to
     * browser devicechange notifications.
     */
    async bind() {
        if (!this.mediaDevices) return;
        await this.requestAudioPermission();
        let devices: MediaDeviceInfo[];
        try {
            devices = await this.mediaDevices.enumerateDevices();
        } catch (e) {
            return;
        }
        $("#input-ui-default").hide();
        const $selectInput = $("#select-audio-input").prop("disabled", false);
        let $selectOutput: JQuery<HTMLElement>;
        if (this.getSupportOutputDeviceSelection()) {
            // Without microphone permission, browsers list devices without ids.
            if (devices.find(device => device.kind === "audiooutput" && device.deviceId)) {
                $("#output-ui-default").hide();
                $selectOutput = $("#select-audio-output").prop("disabled", false);
            } else {
                this.setSupportOutputDeviceSelection(false);
            }
        }
        this.mediaDevices.ondevicechange = () => this.handleMediaDeviceChange();
        this.appendDevices(devices, $selectInput, $selectOutput);
    }

    /**
     * Synchronizes selector options after devices are added or removed.
     */
    private async handleMediaDeviceChange() {
        await this.requestAudioPermission();
        const devices = await this.mediaDevices.enumerateDevices();
        const $selectInput = $("#select-audio-input");
        const $selectOutput = $("#select-audio-output");
        this.removeMissingOptions($selectInput, devices, "audioinput");
        this.removeMissingOptions($selectOutput, devices, "audiooutput");
        this.appendDevices(devices, $selectInput, $selectOutput);
    }

    /**
     * Best-effort permission request so device labels and lists are available.
     */
    private async requestAudioPermission() {
        try {
            await this.mediaDevices.getUserMedia({ audio: true });
        } catch (e) { } // eslint-disable-line no-empty
    }

    /**
     * Removes stale device options and falls back to the default option.
     */
    private removeMissingOptions($select: JQuery<HTMLElement>, devices: MediaDeviceInfo[], kind: MediaDeviceKind) {
        $select.children("option").each((i, e: HTMLOptionElement) => {
            if (e.value === "-1") return;
            if (!devices.find(device => device.deviceId === e.value && device.kind === kind)) {
                e.remove();
                if (e.selected) $select.find("option").eq(0).prop("selected", true).change();
            }
        });
    }

    /**
     * Adds newly discovered input/output devices without duplicating options.
     */
    private appendDevices(devices: MediaDeviceInfo[], $selectInput: JQuery<HTMLElement>, $selectOutput?: JQuery<HTMLElement>) {
        devices.forEach((device) => {
            if (!device.deviceId) return;
            if (device.kind === "audioinput") {
                if ($selectInput.children("option").filter((_, el) => (el as HTMLOptionElement).value === device.deviceId).length) return;
                $selectInput.append(new Option(device.label || device.deviceId, device.deviceId));
            }
            if (this.getSupportOutputDeviceSelection() && device.kind === "audiooutput") {
                if ($selectOutput.children("option").filter((_, el) => (el as HTMLOptionElement).value === device.deviceId).length) return;
                $selectOutput.append(new Option(device.label || device.deviceId, device.deviceId));
            }
        });
    }
}
