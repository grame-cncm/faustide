import { expect, test } from "@playwright/test";
import { openApp } from "./helpers";

test.describe("Export modal", () => {
    test("opening the export modal seeds the project name and default target", async ({ page }) => {
        await openApp(page);
        await page.locator("#btn-export").click();

        await expect(page.locator("#modal-export")).toBeVisible();
        await expect(page.locator("#export-name")).toHaveValue("untitled");
        await expect(page.locator("#export-platform")).toHaveValue("source");
        await expect(page.locator("#export-arch")).toHaveValue("cplusplus");
    });

    test("changing the platform repopulates the architecture options", async ({ page }) => {
        await openApp(page);
        await page.locator("#btn-export").click();
        await expect(page.locator("#modal-export")).toBeVisible();

        await page.locator("#export-platform").selectOption("web");

        await expect(page.locator("#export-arch option")).toHaveCount(2);
        await expect(page.locator("#export-arch option", { hasText: "wasm" })).toHaveCount(1);
        await expect(page.locator("#export-arch option", { hasText: "wap" })).toHaveCount(1);
        await expect.poll(() => page.evaluate(() => window.faustEnv.compileOptions.exportPlatform)).toBe("web");
    });

    test("explains an unreachable or failing service in the modal, with one console line", async ({ page }) => {
        const consoleMessages: { type: string; text: string }[] = [];
        page.on("console", message => consoleMessages.push({ type: message.type(), text: message.text() }));
        await page.route("https://down.example/targets", route => route.abort("connectionrefused"));
        await page.route("https://busy.example/targets", route => route.fulfill({ status: 503, body: "" }));
        await openApp(page);
        await page.locator("#btn-export").click();
        await expect(page.locator("#modal-export")).toBeVisible();

        await page.locator("#export-server").fill("https://down.example");
        await page.locator("#export-server").dispatchEvent("change");
        await expect(page.locator("#export-error")).toHaveText("Could not reach the export service at down.example. Check the server address or your connection.");

        await page.locator("#export-server").fill("https://busy.example");
        await page.locator("#export-server").dispatchEvent("change");
        await expect(page.locator("#export-error")).toHaveText("The export service at busy.example answered 503 Service Unavailable. Try again later.");

        const targetMessages = consoleMessages.filter(message => message.text.includes("/targets"));
        expect(targetMessages.filter(message => message.type === "error")).toEqual([]);
        expect(targetMessages.filter(message => message.type === "warning").map(message => message.text)).toEqual([
            expect.stringMatching(/^Export targets unavailable: https:\/\/down\.example\/targets could not be reached/),
            "Export targets unavailable: https://busy.example/targets answered 503 Service Unavailable"
        ]);
    });
});
