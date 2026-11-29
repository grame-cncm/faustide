import { safeStorage } from "../utils";

/**
 * Minimal storage contract used by the journal. Tests pass an in-memory
 * implementation; production uses `safeStorage`, which wraps `localStorage`
 * and degrades gracefully when browser storage is blocked.
 */
type StorageLike = {
    getItem: (key: string) => string | null;
    setItem: (key: string, value: string) => any;
    removeItem: (key: string) => any;
};

/**
 * localStorage key of the journal. Added after the four `faust_editor_*`
 * settings keys of EditorSettingsStore, which it leaves untouched.
 */
export const UNSAVED_EDITS_KEY = "faust_editor_unsaved";

/** Journal format version, so a future format can ignore this one. */
const JOURNAL_VERSION = 1;

/**
 * Keeps project edits that have not reached BrowserFS yet, so a reload cannot
 * lose them.
 *
 * Project files are saved to BrowserFS (IndexedDB) asynchronously, one second
 * after the last change. An IndexedDB write started while the page unloads is
 * not guaranteed to complete, but a localStorage write is synchronous: the page
 * records the pending text here when it is hidden or unloaded, and startup
 * restores it before the project is shown. The journal is read once and
 * removed, so it never outlives the session that follows.
 *
 * This service is DOM-free; PageLifecycleController decides when to write it.
 */
export class UnsavedEditsJournal {
    private readonly storage: StorageLike;

    constructor(storage: StorageLike = safeStorage) {
        this.storage = storage;
    }

    /**
     * Replaces the journal with the given pending edits, or removes it when
     * there are none.
     *
     * @param files pending text keyed by project file name
     */
    write(files: Record<string, string>) {
        if (!Object.keys(files).length) {
            this.storage.removeItem(UNSAVED_EDITS_KEY);
            return;
        }
        this.storage.setItem(UNSAVED_EDITS_KEY, JSON.stringify({ version: JOURNAL_VERSION, files }));
    }

    /**
     * Reads and removes the journal.
     *
     * @returns the recorded edits keyed by file name; empty when there is no
     *          journal or it is malformed. Entries whose name is not a plain
     *          file name or whose content is not text are dropped.
     */
    take(): Record<string, string> {
        const raw = this.storage.getItem(UNSAVED_EDITS_KEY);
        if (raw) this.storage.removeItem(UNSAVED_EDITS_KEY);
        if (!raw) return {};
        let parsed: unknown;
        try {
            parsed = JSON.parse(raw);
        } catch {
            return {};
        }
        const journal = parsed as { version?: unknown; files?: unknown };
        if (!journal || journal.version !== JOURNAL_VERSION || !journal.files || typeof journal.files !== "object") return {};
        const files: Record<string, string> = {};
        Object.entries(journal.files as Record<string, unknown>).forEach(([name, content]) => {
            if (typeof content === "string" && name && !/[/\\]/.test(name) && name !== "." && name !== "..") files[name] = content;
        });
        return files;
    }
}
