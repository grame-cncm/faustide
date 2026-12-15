type AudioDeviceControllerOptions = {
    mediaDevices?: MediaDevices;
    permissions?: Pick<Permissions, "query">;
    getSupportOutputDeviceSelection: () => boolean;
    setSupportOutputDeviceSelection: (supported: boolean) => void;
    getPreferredOutputDevice?: () => string | undefined;
};

/**
 * Owns audio device discovery and select-option synchronization.
 *
 * Browser permission prompts, devicechange events and microphone permission
 * changes are kept here so the composition root only provides the output
 * device selection capability flag. The output selector is usable only when
 * the browser can pick a device and lists output devices with ids, which it
 * does once the microphone permission is granted, possibly after startup.
 */
export class AudioDeviceController {
    private readonly mediaDevices?: MediaDevices;
    private readonly permissions?: Pick<Permissions, "query">;
    private readonly getSupportOutputDeviceSelection: () => boolean;
    private readonly setSupportOutputDeviceSelection: (supported: boolean) => void;
    private readonly getPreferredOutputDevice: () => string | undefined;
    /** Whether the browser can pick an output device at all, read once at bind. */
    private browserSupportsOutputSelection = false;

    constructor(options: AudioDeviceControllerOptions) {
        this.mediaDevices = options.mediaDevices;
        this.permissions = options.permissions;
        this.getSupportOutputDeviceSelection = options.getSupportOutputDeviceSelection;
        this.setSupportOutputDeviceSelection = options.setSupportOutputDeviceSelection;
        this.getPreferredOutputDevice = options.getPreferredOutputDevice || (() => undefined);
    }

    /**
     * Requests device permission, populates selectors, and subscribes to
     * browser devicechange notifications and microphone permission changes.
     */
    async bind() {
        if (!this.mediaDevices) return;
        this.browserSupportsOutputSelection = this.getSupportOutputDeviceSelection();
        await this.requestAudioPermission();
        let devices: MediaDeviceInfo[];
        try {
            devices = await this.mediaDevices.enumerateDevices();
        } catch (e) {
            return;
        }
        $("#input-ui-default").hide();
        const $selectInput = $("#select-audio-input").prop("disabled", false);
        this.updateOutputSelection(devices);
        this.mediaDevices.ondevicechange = () => this.handleMediaDeviceChange();
        this.appendDevices(devices, $selectInput, $("#select-audio-output"));
        await this.watchMicrophonePermission();
    }

    /**
     * Synchronizes selector options after devices are added or removed, or
     * after the microphone permission changed.
     */
    private async handleMediaDeviceChange() {
        await this.requestAudioPermission();
        const devices = await this.mediaDevices.enumerateDevices();
        const $selectInput = $("#select-audio-input");
        const $selectOutput = $("#select-audio-output");
        this.updateOutputSelection(devices);
        this.removeMissingOptions($selectInput, devices, "audioinput");
        this.removeMissingOptions($selectOutput, devices, "audiooutput");
        this.appendDevices(devices, $selectInput, $selectOutput);
    }

    /**
     * Enables the output selector when the browser can pick a device and lists
     * an output device with an id (browsers hide ids until the microphone
     * permission is granted), else disables it and shows "not supported".
     */
    private updateOutputSelection(devices: MediaDeviceInfo[]) {
        if (!this.browserSupportsOutputSelection) return;
        const selectable = devices.some(device => device.kind === "audiooutput" && !!device.deviceId);
        this.setSupportOutputDeviceSelection(selectable);
        $("#output-ui-default").toggle(!selectable);
        $("#select-audio-output").prop("disabled", !selectable);
    }

    /**
     * Refreshes the device lists when the microphone permission changes, so a
     * permission granted after startup makes the output selector usable. The
     * query is skipped where the browser does not know the "microphone" name.
     */
    private async watchMicrophonePermission() {
        if (!this.permissions) return;
        const status = await this.permissions.query({ name: "microphone" }).catch((): undefined => undefined);
        if (status) status.onchange = () => this.handleMediaDeviceChange();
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
     * The output device saved from an earlier session is selected when it
     * appears, as the audio context is moved to it when created.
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
                const preferred = device.deviceId === this.getPreferredOutputDevice();
                $selectOutput.append(new Option(device.label || device.deviceId, device.deviceId, preferred, preferred));
            }
        });
    }
}
