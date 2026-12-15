import { expect, Page, test } from "@playwright/test";
import { openApp, runDsp, setEditorCode } from "./helpers";

// The output device is picked with AudioContext.setSinkId. Without microphone
// permission (which e2e does not grant) Chromium lists devices without ids, so
// the device list is stubbed; playing on real devices stays a manual check.
const OUTPUT_DEVICES = [
    { deviceId: "default", kind: "audiooutput", label: "Default", groupId: "" },
    { deviceId: "usb-interface", kind: "audiooutput", label: "USB Interface", groupId: "" }
];

type SinkWindow = Window & { sinkIds?: string[] };

// Lists OUTPUT_DEVICES; with `recordSinkIds`, setSinkId only records its
// argument, otherwise the browser's own setSinkId handles the stubbed ids.
const stubOutputDevices = (page: Page, recordSinkIds = false) => page.addInitScript(({ devices, record }) => {
    Object.defineProperty(navigator.mediaDevices, "enumerateDevices", { configurable: true, value: async () => devices });
    if (!record) return;
    const sinkWindow = window as SinkWindow;
    sinkWindow.sinkIds = [];
    Object.defineProperty(AudioContext.prototype, "setSinkId", {
        configurable: true,
        value: async (sinkId: string) => { sinkWindow.sinkIds.push(sinkId); }
    });
}, { devices: OUTPUT_DEVICES, record: recordSinkIds });

const outputSelect = (page: Page) => page.locator("#select-audio-output");
const notSupportedBadge = (page: Page) => page.locator("#output-ui-default");

test.describe("Output device selection", () => {
    test("lists the output devices and sends the output to the one picked", async ({ page }) => {
        await stubOutputDevices(page, true);
        await openApp(page);
        await expect(outputSelect(page)).toBeEnabled();
        await expect(notSupportedBadge(page)).toBeHidden();
        await expect(outputSelect(page).locator("option")).toHaveText(["Default", "USB Interface"]);
        await setEditorCode(page, "import(\"stdfaust.lib\");\nprocess = os.osc(440) <: _, _;");
        await runDsp(page);

        await outputSelect(page).selectOption("usb-interface");

        await expect.poll(() => page.evaluate(() => (window as SinkWindow).sinkIds)).toEqual(["usb-interface"]);
        // Only the context's sink changes: the DSP stays connected, no error.
        expect(await page.evaluate(() => window.faustEnv.audioEnv.dspConnectedToOutput)).toBe(true);
        await expect(page.locator("#alert-faust-code")).toBeHidden();
    });

    test("keeps the picked device after a reload", async ({ page }) => {
        await stubOutputDevices(page, true);
        await openApp(page);
        await outputSelect(page).selectOption("usb-interface");
        await expect.poll(() => page.evaluate(() => (window as SinkWindow).sinkIds)).toEqual(["usb-interface"]);
        expect(await page.evaluate(() => JSON.parse(localStorage.getItem("faust_editor_params")).outputDevice)).toBe("usb-interface");

        await page.reload();
        await page.waitForFunction(() => Boolean(window.faustEnv?.uiEnv?.fileManager));

        await expect(outputSelect(page)).toHaveValue("usb-interface");
        // The new audio context goes to the saved device as soon as it is created.
        await setEditorCode(page, "import(\"stdfaust.lib\");\nprocess = os.osc(440) <: _, _;");
        await runDsp(page);
        await expect.poll(() => page.evaluate(() => (window as SinkWindow).sinkIds)).toEqual(["usb-interface"]);
    });

    test("reports a device the browser refuses and stays on the current one", async ({ page }) => {
        // The real setSinkId does not know the stubbed id and rejects it.
        await stubOutputDevices(page);
        await openApp(page);

        await outputSelect(page).selectOption("usb-interface");

        await expect(page.locator(".alert-faust-code>span")).toContainText("Cannot play on this output device");
        expect(await page.evaluate(() => (window.faustEnv.audioEnv.audioCtx as AudioContext & { sinkId: string }).sinkId)).toBe("");
        // The selector shows the device the output still plays on.
        await expect(outputSelect(page)).toHaveValue("default");
    });

    test("shows 'not supported' when output devices have no ids", async ({ page }) => {
        await openApp(page);

        await expect(notSupportedBadge(page)).toBeVisible();
        await expect(outputSelect(page)).toBeDisabled();
    });

    test("enables the selector when the microphone permission is granted after startup", async ({ page }) => {
        // Devices have no ids until `grantMicrophone` runs, which also fires the
        // permission's change event, as the browser does when the user allows it.
        await page.addInitScript((devices) => {
            type PermissionWindow = Window & { grantMicrophone?: () => void };
            let granted = false;
            const status = { state: "denied", onchange: null as (() => void) | null };
            Object.defineProperty(navigator.mediaDevices, "enumerateDevices", {
                configurable: true,
                value: async () => (granted ? devices : devices.map(device => ({ ...device, deviceId: "", label: "" })))
            });
            Object.defineProperty(navigator.permissions, "query", { configurable: true, value: async () => status });
            (window as PermissionWindow).grantMicrophone = () => {
                granted = true;
                status.state = "granted";
                status.onchange?.();
            };
        }, OUTPUT_DEVICES);
        await openApp(page);
        await expect(notSupportedBadge(page)).toBeVisible();
        await expect(outputSelect(page)).toBeDisabled();

        await page.evaluate(() => (window as Window & { grantMicrophone: () => void }).grantMicrophone());

        await expect(outputSelect(page)).toBeEnabled();
        await expect(notSupportedBadge(page)).toBeHidden();
        await expect(outputSelect(page).locator("option")).toHaveText(["Default", "USB Interface"]);
    });

    test("shows 'not supported' without AudioContext.setSinkId", async ({ page }) => {
        await stubOutputDevices(page);
        await page.addInitScript(() => {
            delete (AudioContext.prototype as AudioContext & { setSinkId?: unknown }).setSinkId;
        });
        await openApp(page);

        await expect(notSupportedBadge(page)).toBeVisible();
        await expect(outputSelect(page)).toBeDisabled();
        await expect(outputSelect(page).locator("option")).toHaveCount(0);
    });
});
