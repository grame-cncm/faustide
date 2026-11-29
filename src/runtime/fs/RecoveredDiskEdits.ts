// Disk-coherence base for a mounted file restored at startup, including one
// whose last edit was recovered from the unsaved-edits journal.
//
// Kept as a function taking narrow structural dependencies (same style as
// DroppedDiskFileTracking.ts) so it is unit-testable without a real
// DiskCoherenceService, FileManager, or disk.

type CoherenceBase = {
    acceptKnownContent(libraryName: string, content: string | Uint8Array): Promise<void>;
};

type SaveOptions = { immediate?: boolean };

export interface RestoredDiskFileDeps {
    coherence: CoherenceBase;
    /** FileManager.persistFile: BrowserFS write, then disk write-back. */
    persistFile(fileName: string, content: string, options: SaveOptions): Promise<void>;
}

/**
 * Sets the accepted disk base of a mounted file restored at startup.
 *
 * Without a recovered edit, the base is the Library content, as before. A
 * recovered edit (see UnsavedEditsJournal) reached neither BrowserFS nor the
 * disk in the previous session, so the base is the text the file held before
 * recovery, the last one both agreed on, and the edit is then written through
 * the normal save path. The disk write-back thus succeeds when the disk still
 * holds that text, and reports a conflict when the file was changed outside
 * Faust IDE meanwhile, instead of overwriting it.
 *
 * @param deps coherence service and FileManager save
 * @param fileName Library name of the mounted file
 * @param current the file's content in the Library now
 * @param recovered the edit recovered from the journal, if any
 * @param before the text the file held before recovery, if it existed
 */
export async function acceptRestoredDiskFile(
    deps: RestoredDiskFileDeps,
    fileName: string,
    current: string | Uint8Array,
    recovered?: string,
    before?: string
): Promise<void> {
    if (recovered === undefined || before === undefined) {
        await deps.coherence.acceptKnownContent(fileName, current);
        return;
    }
    await deps.coherence.acceptKnownContent(fileName, before);
    await deps.persistFile(fileName, recovered, { immediate: true });
}
