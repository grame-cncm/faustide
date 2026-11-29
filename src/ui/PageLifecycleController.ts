type PageLifecycleControllerOptions = {
    /** Text of the saves that have not reached BrowserFS yet, by file name. */
    pendingTextContents: () => Record<string, string>;
    /** Writes the debounced saves now. */
    flushPendingSaves: () => Promise<void>;
    /** Records pending text synchronously so the next session can restore it. */
    journal: { write: (files: Record<string, string>) => void };
    /** Window and document to listen on; the browser globals by default. */
    win?: Window;
    doc?: Document;
};

/**
 * Secures unsaved project edits when the page is hidden or unloaded.
 *
 * Project saves reach BrowserFS one second after the last change, so a reload
 * or a closed tab within that second used to lose the latest edits. When the
 * page is hidden (tab switch, minimized window, and the first step of a reload
 * or close) this controller records the pending text in the localStorage
 * journal, synchronously, then writes the pending saves at once and clears the
 * journal if they all completed. On `pagehide`, the last event a reload is
 * guaranteed to deliver, it records the journal again and starts the writes,
 * which may not finish before the page is gone; startup restores the journal.
 *
 * This is the DOM boundary only: what is pending and how it is written belong
 * to ProjectRuntimeController, how it is recorded to UnsavedEditsJournal.
 */
export class PageLifecycleController {
    private readonly options: PageLifecycleControllerOptions;

    constructor(options: PageLifecycleControllerOptions) {
        this.options = options;
    }

    /**
     * Listens for the page being hidden and unloaded.
     */
    bind() {
        const win = this.options.win || window;
        const doc = this.options.doc || document;
        doc.addEventListener("visibilitychange", () => {
            if (doc.visibilityState === "hidden") void this.secure();
        });
        win.addEventListener("pagehide", () => void this.secure());
    }

    /**
     * Records the pending edits, writes them, then records what is still
     * pending (nothing, once every write succeeded).
     */
    private async secure() {
        const { pendingTextContents, flushPendingSaves, journal } = this.options;
        journal.write(pendingTextContents());
        await flushPendingSaves();
        journal.write(pendingTextContents());
    }
}
