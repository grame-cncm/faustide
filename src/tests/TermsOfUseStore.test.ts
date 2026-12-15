import { describe, expect, it } from "vitest";
import { TERMS_OF_USE_KEY, TERMS_OF_USE_VERSION, TermsOfUseStore } from "../runtime/TermsOfUseStore";

const memoryStorage = (initial: Record<string, string> = {}) => {
    const values = new Map(Object.entries(initial));
    return {
        values,
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => { values.set(key, value); }
    };
};

describe("TermsOfUseStore", () => {
    it("has not accepted anything at first", () => {
        expect(new TermsOfUseStore(memoryStorage()).isAccepted()).toBe(false);
    });

    it("remembers the accepted version under its own key", () => {
        const storage = memoryStorage();
        const store = new TermsOfUseStore(storage);

        store.accept();

        expect(store.isAccepted()).toBe(true);
        expect(storage.values.get(TERMS_OF_USE_KEY)).toBe(TERMS_OF_USE_VERSION);
        expect(new TermsOfUseStore(storage).isAccepted()).toBe(true);
    });

    it("asks again when an older version was accepted", () => {
        expect(new TermsOfUseStore(memoryStorage({ [TERMS_OF_USE_KEY]: "2000-01-01" })).isAccepted()).toBe(false);
    });

    it("uses localStorage by default", () => {
        localStorage.setItem(TERMS_OF_USE_KEY, TERMS_OF_USE_VERSION);

        expect(new TermsOfUseStore().isAccepted()).toBe(true);
    });
});
