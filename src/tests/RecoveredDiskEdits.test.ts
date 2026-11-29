import { describe, expect, it, vi } from "vitest";
import { acceptRestoredDiskFile } from "../runtime/fs/RecoveredDiskEdits";

const deps = () => {
    const calls: string[] = [];
    return {
        calls,
        coherence: {
            acceptKnownContent: vi.fn(async (name: string, content: string | Uint8Array) => { calls.push(`accept ${name} ${String(content)}`); })
        },
        persistFile: vi.fn(async (name: string, content: string) => { calls.push(`persist ${name} ${content}`); })
    };
};

describe("acceptRestoredDiskFile", () => {
    it("accepts the Library content when nothing was recovered", async () => {
        const d = deps();

        await acceptRestoredDiskFile(d, "main.dsp", "process = 0;");

        expect(d.calls).toEqual(["accept main.dsp process = 0;"]);
        expect(d.persistFile).not.toHaveBeenCalled();
    });

    it("accepts the text before recovery, then writes the recovered edit through the save path", async () => {
        const d = deps();

        await acceptRestoredDiskFile(d, "main.dsp", "process = 1;", "process = 1;", "process = 0;");

        expect(d.calls).toEqual(["accept main.dsp process = 0;", "persist main.dsp process = 1;"]);
        expect(d.persistFile).toHaveBeenCalledWith("main.dsp", "process = 1;", { immediate: true });
    });

    it("falls back to the Library content for a recovered file that did not exist before", async () => {
        const d = deps();

        await acceptRestoredDiskFile(d, "new.dsp", "process = 1;", "process = 1;", undefined);

        expect(d.calls).toEqual(["accept new.dsp process = 1;"]);
    });
});
