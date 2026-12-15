import { beforeEach, describe, expect, it, vi } from "vitest";
import { AudioDeviceController } from "../ui/AudioDeviceController";

const device = (deviceId: string, kind: MediaDeviceKind, label = deviceId) => ({
    deviceId,
    kind,
    label,
    groupId: "",
    toJSON: () => ({})
}) as MediaDeviceInfo;

const setupDom = () => {
    document.body.innerHTML = `
        <div id="input-ui-default"></div>
        <div id="output-ui-default"></div>
        <select id="select-audio-input" disabled>
            <option value="-1">File</option>
        </select>
        <select id="select-audio-output" disabled>
            <option value="-1">Default</option>
        </select>
    `;
};

describe("AudioDeviceController", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        setupDom();
    });

    it("does nothing when mediaDevices is unavailable", async () => {
        const setSupport = vi.fn();
        await new AudioDeviceController({
            mediaDevices: undefined,
            getSupportOutputDeviceSelection: () => true,
            setSupportOutputDeviceSelection: setSupport
        }).bind();

        expect($("#select-audio-input").prop("disabled")).toBe(true);
        expect(setSupport).not.toHaveBeenCalled();
    });

    it("enables selectors and appends discovered input and output devices", async () => {
        const mediaDevices = {
            getUserMedia: vi.fn(async () => ({})),
            enumerateDevices: vi.fn(async () => [
                device("mic", "audioinput", "Mic"),
                device("speaker", "audiooutput", "Speaker")
            ]),
            ondevicechange: null
        };
        await new AudioDeviceController({
            mediaDevices: mediaDevices as any,
            getSupportOutputDeviceSelection: () => true,
            setSupportOutputDeviceSelection: vi.fn()
        }).bind();

        expect(mediaDevices.getUserMedia).toHaveBeenCalledWith({ audio: true });
        expect($("#input-ui-default").css("display")).toBe("none");
        expect($("#output-ui-default").css("display")).toBe("none");
        expect($("#select-audio-input").prop("disabled")).toBe(false);
        expect($("#select-audio-output").prop("disabled")).toBe(false);
        expect($("#select-audio-input option[value=mic]").text()).toBe("Mic");
        expect($("#select-audio-output option[value=speaker]").text()).toBe("Speaker");
        expect(mediaDevices.ondevicechange).toEqual(expect.any(Function));
    });

    it("turns output selection off when no output device has an id", async () => {
        const setSupport = vi.fn();
        await new AudioDeviceController({
            mediaDevices: {
                getUserMedia: vi.fn(async () => {
                    throw new DOMException("denied", "NotAllowedError");
                }),
                // Without microphone permission, devices are listed without ids.
                enumerateDevices: vi.fn(async () => [device("mic", "audioinput"), device("", "audiooutput")]),
                ondevicechange: null
            } as any,
            getSupportOutputDeviceSelection: () => true,
            setSupportOutputDeviceSelection: setSupport
        }).bind();

        expect(setSupport).toHaveBeenCalledWith(false);
        expect($("#select-audio-output").prop("disabled")).toBe(true);
        expect($("#output-ui-default").css("display")).not.toBe("none");
    });

    // Devices without ids until the microphone permission is granted, then with ids.
    const bindWithLatePermission = async (supportedByBrowser = true) => {
        let support = supportedByBrowser;
        let granted = false;
        const status = { onchange: null as (() => Promise<void>) | null };
        const permissions = { query: vi.fn(async () => status) };
        const mediaDevices = {
            getUserMedia: vi.fn(async () => {
                if (!granted) throw new DOMException("denied", "NotAllowedError");
                return {};
            }),
            enumerateDevices: vi.fn(async () => granted
                ? [device("default", "audiooutput", "Default"), device("speaker", "audiooutput", "Speaker")]
                : [device("", "audiooutput")]),
            ondevicechange: null
        };
        await new AudioDeviceController({
            mediaDevices: mediaDevices as any,
            permissions: permissions as any,
            getSupportOutputDeviceSelection: () => support,
            setSupportOutputDeviceSelection: (supported) => { support = supported; }
        }).bind();
        return {
            permissions,
            getSupport: () => support,
            grant: async () => {
                granted = true;
                await status.onchange();
            },
            revoke: async () => {
                granted = false;
                await status.onchange();
            }
        };
    };

    it("enables the output selector when the microphone permission is granted later", async () => {
        const { permissions, getSupport, grant } = await bindWithLatePermission();
        expect(permissions.query).toHaveBeenCalledWith({ name: "microphone" });
        expect($("#select-audio-output").prop("disabled")).toBe(true);
        expect(getSupport()).toBe(false);

        await grant();

        expect(getSupport()).toBe(true);
        expect($("#select-audio-output").prop("disabled")).toBe(false);
        expect($("#output-ui-default").css("display")).toBe("none");
        expect($("#select-audio-output option[value=speaker]").text()).toBe("Speaker");
    });

    it("disables the output selector again when the permission is revoked", async () => {
        const { getSupport, grant, revoke } = await bindWithLatePermission();
        await grant();

        await revoke();

        expect(getSupport()).toBe(false);
        expect($("#select-audio-output").prop("disabled")).toBe(true);
        expect($("#output-ui-default").css("display")).not.toBe("none");
        expect($("#select-audio-output option[value=speaker]").length).toBe(0);
    });

    it("keeps the output selector off when the browser cannot pick a device", async () => {
        const { getSupport, grant } = await bindWithLatePermission(false);

        await grant();

        expect(getSupport()).toBe(false);
        expect($("#select-audio-output").prop("disabled")).toBe(true);
        expect($("#select-audio-output option[value=speaker]").length).toBe(0);
    });

    it("binds when the browser does not know the microphone permission", async () => {
        const mediaDevices = {
            getUserMedia: vi.fn(async () => ({})),
            enumerateDevices: vi.fn(async () => [device("speaker", "audiooutput", "Speaker")]),
            ondevicechange: null
        };
        await new AudioDeviceController({
            mediaDevices: mediaDevices as any,
            permissions: { query: vi.fn(async () => { throw new TypeError("unknown permission"); }) } as any,
            getSupportOutputDeviceSelection: () => true,
            setSupportOutputDeviceSelection: vi.fn()
        }).bind();

        expect($("#select-audio-output").prop("disabled")).toBe(false);
        expect($("#select-audio-output option[value=speaker]").text()).toBe("Speaker");
    });

    it("selects the output device saved from an earlier session when it is listed", async () => {
        await new AudioDeviceController({
            mediaDevices: {
                getUserMedia: vi.fn(async () => ({})),
                enumerateDevices: vi.fn(async () => [
                    device("default", "audiooutput", "Default"),
                    device("speaker", "audiooutput", "Speaker")
                ]),
                ondevicechange: null
            } as any,
            getSupportOutputDeviceSelection: () => true,
            setSupportOutputDeviceSelection: vi.fn(),
            getPreferredOutputDevice: () => "speaker"
        }).bind();

        expect($("#select-audio-output").val()).toBe("speaker");
    });

    it("refreshes options on device changes", async () => {
        const changeHandler = vi.fn();
        $("#select-audio-input").append(new Option("Old", "old"));
        $("#select-audio-input").val("old").on("change", changeHandler);
        const snapshots = [
            [device("old", "audioinput"), device("speaker", "audiooutput")],
            [device("mic", "audioinput"), device("speaker", "audiooutput")]
        ];
        const mediaDevices = {
            getUserMedia: vi.fn(async () => ({})),
            enumerateDevices: vi.fn(async () => snapshots.shift()),
            ondevicechange: null as (() => Promise<void>) | null
        };
        await new AudioDeviceController({
            mediaDevices: mediaDevices as any,
            getSupportOutputDeviceSelection: () => true,
            setSupportOutputDeviceSelection: vi.fn()
        }).bind();

        await mediaDevices.ondevicechange();

        expect($("#select-audio-input option[value=old]").length).toBe(0);
        expect($("#select-audio-input option[value=mic]").length).toBe(1);
        expect($("#select-audio-input").val()).toBe("-1");
        expect(changeHandler).toHaveBeenCalled();
    });
});
