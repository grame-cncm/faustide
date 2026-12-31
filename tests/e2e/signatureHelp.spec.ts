import { test, expect } from "@playwright/test";
import { openApp, setEditorCode } from "./helpers";

test("Faust library parameter hints follow the cursor through nested calls", async ({ page }) => {
    await openApp(page);
    const code = "process = ba.pulsen";
    await setEditorCode(page, code);
    await page.evaluate(column => {
        const editor = window.faustEnv.editor;
        editor.setPosition({ lineNumber: 1, column });
        editor.focus();
    }, code.length + 1);
    const active = page.locator(".parameter-hints-widget.visible .parameter.active");
    await page.keyboard.type("(");
    await expect(active).toHaveText("n");
    await page.keyboard.type("min(1, 2),");
    await expect(active).toHaveText("p");
    await page.keyboard.type("8)");
    await expect(active).toHaveCount(0);
});
