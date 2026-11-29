import { describe, expect, it, vi } from "vitest";
import { PageLifecycleController } from "../ui/PageLifecycleController";

const setVisibility = (state: DocumentVisibilityState) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
};

const flush = async () => {
    await Promise.resolve();
    await Promise.resolve();
};

const bindController = () => {
    let pending: Record<string, string> = { "main.dsp": "process = 1;" };
    const journal = { write: vi.fn() };
    const flushPendingSaves = vi.fn(async () => { pending = {}; });
    new PageLifecycleController({
        pendingTextContents: () => pending,
        flushPendingSaves,
        journal
    }).bind();
    return { journal, flushPendingSaves };
};

describe("PageLifecycleController", () => {
    it("records, writes, then clears the pending edits when the page is hidden", async () => {
        const { journal, flushPendingSaves } = bindController();

        setVisibility("hidden");
        document.dispatchEvent(new Event("visibilitychange"));
        await flush();

        expect(journal.write).toHaveBeenNthCalledWith(1, { "main.dsp": "process = 1;" });
        expect(flushPendingSaves).toHaveBeenCalledTimes(1);
        expect(journal.write).toHaveBeenNthCalledWith(2, {});
        setVisibility("visible");
    });

    it("records the pending edits synchronously on pagehide", () => {
        const { journal, flushPendingSaves } = bindController();

        window.dispatchEvent(new Event("pagehide"));

        // Before any await: the journal must already hold the edits when the
        // page is torn down right after the event.
        expect(journal.write).toHaveBeenCalledWith({ "main.dsp": "process = 1;" });
        expect(flushPendingSaves).toHaveBeenCalledTimes(1);
    });

    it("does nothing when the page becomes visible", async () => {
        const { journal, flushPendingSaves } = bindController();

        setVisibility("visible");
        document.dispatchEvent(new Event("visibilitychange"));
        await flush();

        expect(journal.write).not.toHaveBeenCalled();
        expect(flushPendingSaves).not.toHaveBeenCalled();
    });
});
