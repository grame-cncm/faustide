import { describe, expect, it } from "vitest";
import { UNSAVED_EDITS_KEY, UnsavedEditsJournal } from "../runtime/UnsavedEditsJournal";

const memoryStorage = () => {
    const items = new Map<string, string>();
    return {
        items,
        getItem: (key: string) => (items.has(key) ? items.get(key) : null),
        setItem: (key: string, value: string) => { items.set(key, value); },
        removeItem: (key: string) => { items.delete(key); }
    };
};

describe("UnsavedEditsJournal", () => {
    it("returns the recorded edits once, then nothing", () => {
        const storage = memoryStorage();
        const journal = new UnsavedEditsJournal(storage);

        journal.write({ "main.dsp": "process = 1;", "lib.lib": "foo = _;" });

        expect(journal.take()).toEqual({ "main.dsp": "process = 1;", "lib.lib": "foo = _;" });
        expect(storage.items.has(UNSAVED_EDITS_KEY)).toBe(false);
        expect(journal.take()).toEqual({});
    });

    it("removes the journal when there is nothing pending", () => {
        const storage = memoryStorage();
        const journal = new UnsavedEditsJournal(storage);

        journal.write({ "main.dsp": "process = 1;" });
        journal.write({});

        expect(storage.items.has(UNSAVED_EDITS_KEY)).toBe(false);
    });

    it("ignores and removes a malformed or foreign journal", () => {
        const storage = memoryStorage();
        const journal = new UnsavedEditsJournal(storage);

        storage.setItem(UNSAVED_EDITS_KEY, "{not json");
        expect(journal.take()).toEqual({});
        expect(storage.items.has(UNSAVED_EDITS_KEY)).toBe(false);

        storage.setItem(UNSAVED_EDITS_KEY, JSON.stringify({ version: 99, files: { "main.dsp": "x" } }));
        expect(journal.take()).toEqual({});
    });

    it("drops entries that are not a plain file name with text content", () => {
        const storage = memoryStorage();
        const journal = new UnsavedEditsJournal(storage);
        storage.setItem(UNSAVED_EDITS_KEY, JSON.stringify({
            version: 1,
            files: { "main.dsp": "ok", "../escape.dsp": "x", "a\\b.dsp": "x", "..": "x", "bin.wav": [1, 2] }
        }));

        expect(journal.take()).toEqual({ "main.dsp": "ok" });
    });
});
