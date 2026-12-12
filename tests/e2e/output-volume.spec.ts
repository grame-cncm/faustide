import { expect, Page, test } from "@playwright/test";
import { openApp, runDsp, setEditorCode } from "./helpers";

// A 0.5-amplitude sine has an RMS of 0.5 / sqrt(2), i.e. about -9.03 dBFS.
const SINE_DSP = "import(\"stdfaust.lib\");\nprocess = os.osc(440) * 0.5 <: _, _;";
const SINE_DB = 20 * Math.log10(0.5 / Math.SQRT2);

// Level (dBFS) measured by the output meter, which taps the volume gain, so it
// is the level actually sent to the destination.
const outputMeterDb = (page: Page) => page.evaluate(() => window.faustEnv.audioEnv.gainUIOutput.state.levels[0]);

// RMS of the output analyser, which reads the DSP before the volume stage.
const analyserRms = (page: Page) => page.evaluate(() => {
    const analyser = window.faustEnv.audioEnv.analyserOutput;
    const data = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    return Math.sqrt(sum / data.length);
});

const outputGain = (page: Page) => page.evaluate(() => window.faustEnv.audioEnv.gainOutput.gain.value);

// Output volume saved in the compile options.
const savedVolume = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("faust_editor_params")).outputVolume);

test.describe("Output volume", () => {
    test("the DSP reaches the destination through the output gain at unity by default", async ({ page }) => {
        await openApp(page);
        await setEditorCode(page, SINE_DSP);
        await runDsp(page);

        await expect(page.locator("#output-gain canvas")).toBeVisible();
        expect(await outputGain(page)).toBe(1);
        await expect.poll(() => outputMeterDb(page), { timeout: 15000 }).toBeCloseTo(SINE_DB, 0);
    });

    test("the volume scales the output level without touching the analyser", async ({ page }) => {
        await openApp(page);
        await setEditorCode(page, SINE_DSP);
        await runDsp(page);
        await expect.poll(() => outputMeterDb(page), { timeout: 15000 }).toBeCloseTo(SINE_DB, 0);

        await page.evaluate(() => { window.faustEnv.audioEnv.gainUIOutput.value = -20; });
        await expect.poll(() => outputMeterDb(page), { timeout: 15000 }).toBeCloseTo(SINE_DB - 20, 0);
        // The analyser (and the recorder/plot, fed from the DSP) keep the DSP's own level.
        await expect.poll(() => analyserRms(page)).toBeCloseTo(0.5 / Math.SQRT2, 1);
    });

    test("the fader sets the volume by click and resets to 0 dB on double-click", async ({ page }) => {
        await openApp(page);
        await setEditorCode(page, SINE_DSP);
        await runDsp(page);
        const canvas = page.locator("#output-gain canvas");
        const box = await canvas.boundingBox();

        // The fader is linear in dB over [-70, +10]: three quarters of the width is -10 dB.
        await canvas.click({ position: { x: box.width * 0.75, y: 2 } });
        // The fader snaps to whole pixels, so compare against its actual value.
        await expect.poll(() => page.evaluate(() => window.faustEnv.audioEnv.gainUIOutput.value)).toBeCloseTo(-10, 0);
        const faderDb = await page.evaluate(() => window.faustEnv.audioEnv.gainUIOutput.value);
        await expect.poll(() => outputGain(page)).toBeCloseTo(10 ** (faderDb / 20), 5);
        await expect.poll(() => outputMeterDb(page), { timeout: 15000 }).toBeCloseTo(SINE_DB - 10, 0);

        await canvas.dblclick({ position: { x: box.width * 0.25, y: 2 } });
        await expect.poll(() => outputGain(page)).toBeCloseTo(1, 5);
    });

    test("the fader stops at 0 dB so the volume cannot add gain", async ({ page }) => {
        await openApp(page);
        await setEditorCode(page, SINE_DSP);
        await runDsp(page);
        await page.evaluate(() => { window.faustEnv.audioEnv.gainUIOutput.value = -20; });
        const canvas = page.locator("#output-gain canvas");
        const box = await canvas.boundingBox();

        // The right end of the scale is +10 dB, but the output fader stops at 0 dB.
        await canvas.click({ position: { x: box.width - 1, y: 2 } });
        await expect.poll(() => page.evaluate(() => window.faustEnv.audioEnv.gainUIOutput.value)).toBe(0);
        await page.evaluate(() => { window.faustEnv.audioEnv.gainUIOutput.value = 6; });
        expect(await page.evaluate(() => window.faustEnv.audioEnv.gainUIOutput.value)).toBe(0);
        await expect.poll(() => outputGain(page)).toBeCloseTo(1, 5);
        await expect.poll(() => outputMeterDb(page), { timeout: 15000 }).toBeCloseTo(SINE_DB, 0);
    });

    test("a volume change glides to the new gain instead of stepping", async ({ page }) => {
        await openApp(page);
        await setEditorCode(page, SINE_DSP);
        await runDsp(page);
        await expect.poll(() => outputMeterDb(page), { timeout: 15000 }).toBeCloseTo(SINE_DB, 0);

        // Move the fader from 0 to -40 dB and sample the gain as the audio thread renders it.
        const samples = await page.evaluate(async () => {
            const { gainUIOutput, gainOutput } = window.faustEnv.audioEnv;
            gainUIOutput.value = -40;
            const values: number[] = [];
            const start = performance.now();
            while (performance.now() - start < 100) {
                values.push(gainOutput.gain.value);
                await new Promise(resolve => setTimeout(resolve, 1));
            }
            return values;
        });
        // A step would only show 1 then 0.01; a glide goes through the values in between.
        expect(samples.some(v => v > 0.02 && v < 0.98)).toBe(true);
        expect(samples[samples.length - 1]).toBeCloseTo(0.01, 3);
    });

    test("the volume is saved with the compile options, across a reload and an IDE update", async ({ page }) => {
        await openApp(page);
        await setEditorCode(page, SINE_DSP);
        await runDsp(page);
        const canvas = page.locator("#output-gain canvas");
        const box = await canvas.boundingBox();
        await canvas.click({ position: { x: box.width * 0.75, y: 2 } });
        const faderDb = await page.evaluate(() => window.faustEnv.audioEnv.gainUIOutput.value);
        expect(faderDb).toBeCloseTo(-10, 0);
        expect(await savedVolume(page)).toBe(faderDb);

        const reloadAndRun = async () => {
            await page.reload();
            await page.waitForFunction(() => Boolean(window.faustEnv && window.faustEnv.uiEnv && window.faustEnv.uiEnv.fileManager));
            await setEditorCode(page, SINE_DSP);
            await runDsp(page);
        };
        await reloadAndRun();
        expect(await page.evaluate(() => window.faustEnv.audioEnv.gainUIOutput.value)).toBe(faderDb);
        expect(await outputGain(page)).toBeCloseTo(10 ** (faderDb / 20), 5);
        await expect.poll(() => outputMeterDb(page), { timeout: 15000 }).toBeCloseTo(SINE_DB + faderDb, 0);

        // Options saved by another IDE version are dropped, but not the volume.
        await page.evaluate(() => localStorage.setItem("faust_editor_version", "0.0.0"));
        await reloadAndRun();
        expect(await page.evaluate(() => window.faustEnv.audioEnv.gainUIOutput.value)).toBe(faderDb);
    });

    test("dragging the fader saves the volume once, when it is released", async ({ page }) => {
        await openApp(page);
        await setEditorCode(page, SINE_DSP);
        await runDsp(page);
        await page.evaluate(() => {
            const counter = window as unknown as { paramWrites: number };
            const setItem = Storage.prototype.setItem;
            counter.paramWrites = 0;
            Storage.prototype.setItem = function (key: string, value: string) {
                if (key === "faust_editor_params") counter.paramWrites++;
                return setItem.call(this, key, value);
            };
        });
        const box = await page.locator("#output-gain canvas").boundingBox();

        await page.mouse.move(box.x + box.width * 0.25, box.y + 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width * 0.75, box.y + 2, { steps: 20 });
        await page.mouse.up();

        const faderDb = await page.evaluate(() => window.faustEnv.audioEnv.gainUIOutput.value);
        expect(faderDb).toBeCloseTo(-10, 0);
        expect(await page.evaluate(() => (window as unknown as { paramWrites: number }).paramWrites)).toBe(1);
        expect(await savedVolume(page)).toBe(faderDb);
    });

    test("the fader track above 0 dB is shaded", async ({ page }) => {
        await openApp(page);
        await setEditorCode(page, SINE_DSP);
        await runDsp(page);
        // Alpha of a pixel in the fader row, which is centered two bar widths (16 px) above the bottom.
        const faderRowAlpha = (xRatio: number) => page.evaluate((ratio) => {
            const canvas = document.querySelector<HTMLCanvasElement>("#output-gain canvas");
            return canvas.getContext("2d").getImageData(Math.round(canvas.width * ratio), canvas.height - 16, 1, 1).data[3];
        }, xRatio);

        // 0 dB is at 7/8 of the -70..+10 dB scale: only the track to its right is shaded.
        await expect.poll(() => faderRowAlpha(0.97)).toBeGreaterThan(0);
        expect(await faderRowAlpha(0.6)).toBe(0);
    });

    test("the volume survives a recompile and the DAC toggle", async ({ page }) => {
        await openApp(page);
        await setEditorCode(page, SINE_DSP);
        await runDsp(page);
        await page.evaluate(() => { window.faustEnv.audioEnv.gainUIOutput.value = -20; });

        await page.locator(".btn-dac").first().click();
        await expect.poll(() => page.evaluate(() => window.faustEnv.audioEnv.dspConnectedToOutput)).toBe(false);
        await expect.poll(() => outputMeterDb(page), { timeout: 15000 }).toBe(-Infinity);
        await page.locator(".btn-dac").first().click();

        await page.locator("#btn-run").click();
        await expect.poll(() => outputMeterDb(page), { timeout: 15000 }).toBeCloseTo(SINE_DB - 20, 0);
        expect(await page.evaluate(() => window.faustEnv.audioEnv.gainUIOutput.value)).toBe(-20);
    });
});
