import { expect, test } from "@playwright/test";
import { openApp, setEditorCode } from "./helpers";

test.describe("Project persistence", () => {
    test("an edit survives a reload made before its debounced save", async ({ page }) => {
        await openApp(page);
        const code = "import(\"stdfaust.lib\");\n// reload-marker\nprocess = os.osc(440);";
        await setEditorCode(page, code);

        // Reload at once: the one-second save debounce has not fired yet.
        await page.reload();
        await page.waitForFunction(() => Boolean(window.faustEnv && window.faustEnv.uiEnv && window.faustEnv.uiEnv.fileManager));

        await expect.poll(() => page.evaluate(() => window.faustEnv.editor.getValue())).toBe(code);
        // The recovered edit is written to the project and the journal is gone.
        expect(await page.evaluate(() => localStorage.getItem("faust_editor_unsaved"))).toBeNull();
    });

    test("an edit saved before the reload is kept and no journal is left", async ({ page }) => {
        await openApp(page);
        const code = "import(\"stdfaust.lib\");\n// saved-marker\nprocess = os.osc(220);";
        await setEditorCode(page, code);
        await page.waitForTimeout(1500); // let the debounced save run

        await page.reload();
        await page.waitForFunction(() => Boolean(window.faustEnv && window.faustEnv.uiEnv && window.faustEnv.uiEnv.fileManager));

        await expect.poll(() => page.evaluate(() => window.faustEnv.editor.getValue())).toBe(code);
        expect(await page.evaluate(() => localStorage.getItem("faust_editor_unsaved"))).toBeNull();
    });
});
