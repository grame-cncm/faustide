import { expect, test, type Page } from "@playwright/test";
import { openApp } from "./helpers";

/** Answers the upload and the build of an export, and counts the uploads. */
const mockExport = async (page: Page) => {
    const uploads: string[] = [];
    await page.route("https://faustservice.inria.fr/filepost", (route) => {
        uploads.push(route.request().method());
        return route.fulfill({ body: "0123abcd" });
    });
    await page.route("https://faustservice.inria.fr/0123abcd/**/precompile", route => route.fulfill({ body: "DONE" }));
    return uploads;
};

test.describe("Terms of use of the compilation service", () => {
    test("nothing is sent before the terms are accepted, and they are asked once", async ({ page }) => {
        const uploads = await mockExport(page);
        await openApp(page);
        await page.locator("#btn-export").click();
        await expect(page.locator("#modal-export")).toBeVisible();
        await expect(page.locator("#export-terms-notice")).toBeVisible();

        await page.locator("#export-submit").click();
        await expect(page.locator("#modal-terms")).toBeVisible();
        await expect(page.locator("#terms-accept")).toBeVisible();
        await page.locator("#terms-decline").click();
        await expect(page.locator("#modal-terms")).toBeHidden();
        // The backdrop of the terms fades out; only the export modal's remains.
        await expect(page.locator(".modal-backdrop")).toHaveCount(1);
        await expect(page.locator("#modal-export")).toBeVisible();
        await expect(page.locator("body")).toHaveClass(/modal-open/);
        expect(uploads).toEqual([]);

        await page.locator("#export-submit").click();
        await expect(page.locator("#modal-terms")).toBeVisible();
        await page.locator("#terms-accept").click();
        await expect(page.locator("#modal-terms")).toBeHidden();
        await expect.poll(() => uploads.length).toBe(1);
        await expect(page.locator("#export-download")).toBeVisible();

        await page.locator("#export-submit").click();
        await expect.poll(() => uploads.length).toBe(2);
        await expect(page.locator("#modal-terms")).toBeHidden();

        await page.reload();
        await page.waitForFunction(() => Boolean(window.faustEnv && window.faustEnv.uiEnv && window.faustEnv.uiEnv.fileManager));
        await page.locator("#btn-export").click();
        await expect(page.locator("#modal-export")).toBeVisible();
        await page.locator("#export-submit").click();
        await expect.poll(() => uploads.length).toBe(3);
        await expect(page.locator("#modal-terms")).toBeHidden();
    });

    test("the link in the export modal shows the terms for reading only", async ({ page }) => {
        const uploads = await mockExport(page);
        await openApp(page);
        await page.locator("#btn-export").click();
        await expect(page.locator("#modal-export")).toBeVisible();

        await page.locator("#export-terms-notice .terms-of-use-link").click();

        await expect(page.locator("#modal-terms")).toBeVisible();
        await expect(page.locator("#modal-terms")).toContainText("Do not send code whose confidentiality matters to you.");
        await expect(page.locator("#modal-terms")).toContainText("N'envoyez pas de code dont la confidentialité vous importe.");
        await expect(page.locator("#terms-accept")).toBeHidden();
        await page.locator("#terms-reading button").click();
        await expect(page.locator("#modal-terms")).toBeHidden();
        expect(uploads).toEqual([]);
    });
});
