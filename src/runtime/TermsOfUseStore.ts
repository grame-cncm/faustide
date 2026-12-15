import { safeStorage } from "../utils";

/**
 * Minimal storage contract used by the store. Tests pass an in-memory
 * implementation; production uses `safeStorage`, which wraps `localStorage`
 * and degrades gracefully when browser storage is blocked.
 */
type StorageLike = {
    getItem: (key: string) => string | null;
    setItem: (key: string, value: string) => any;
};

/**
 * localStorage key of the accepted terms of use. Added after the four
 * `faust_editor_*` settings keys of EditorSettingsStore, which it leaves
 * untouched.
 */
export const TERMS_OF_USE_KEY = "faust_editor_terms_of_use";

/**
 * Version of the terms of use shown in `#modal-terms`: the date of the text.
 * Change it when the text changes, so that every user accepts the new one.
 */
export const TERMS_OF_USE_VERSION = "2026-12-07";

/**
 * Remembers whether the user accepted the terms of use of the Faust
 * compilation service, and which version.
 *
 * The terms must be accepted once before any code is sent to the service;
 * a newer version must be accepted again. When browser storage is blocked,
 * nothing is remembered and the terms are asked again at the next upload.
 *
 * This service is DOM-free; TermsOfUseController shows the terms.
 */
export class TermsOfUseStore {
    private readonly storage: StorageLike;

    constructor(storage: StorageLike = safeStorage) {
        this.storage = storage;
    }

    /** @returns true when the current version of the terms was accepted */
    isAccepted() {
        return this.storage.getItem(TERMS_OF_USE_KEY) === TERMS_OF_USE_VERSION;
    }

    /** Records that the current version of the terms was accepted. */
    accept() {
        this.storage.setItem(TERMS_OF_USE_KEY, TERMS_OF_USE_VERSION);
    }
}
