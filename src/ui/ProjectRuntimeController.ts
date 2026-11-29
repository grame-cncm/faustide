import type { FileManager } from "../FileManager";
import type { ProjectPersistence } from "../runtime/ProjectPersistence";
import type { FaustEditorAudioEnv, FaustEditorCompileOptions } from "../runtime/types";
import type { AlertController } from "./AlertController";

type EditorContentAdapter = {
    getValue: () => string;
    getModel: () => {
        onDidChangeContent: (handler: () => void) => unknown;
    };
};

type ProjectRuntimeControllerOptions = {
    compileOptions: FaustEditorCompileOptions;
    audioEnv: FaustEditorAudioEnv;
    projectPersistence: ProjectPersistence;
    alertController: AlertController;
    saveEditorParams: () => void;
    runDsp: (code: string) => Promise<{ success: boolean; error?: Error }>;
    updateDiagram: (code: string) => { success: boolean; error?: Error };
    /**
     * Called after each BrowserFS write for files that have a known disk
     * origin (open in-place, invariant I5).  Errors are shown via alertController.
     */
    onDiskSave?: (fileName: string, content: string | Uint8Array) => Promise<void>;
    /** Called after a file has been removed from durable project storage. */
    onFileDelete?: (fileName: string) => void;
};

type SaveOptions = { immediate?: boolean; skipDiskSave?: boolean };

/** A save requested by FileManager that has not reached BrowserFS yet. */
type PendingSave = { content: string | Uint8Array; options: SaveOptions };

/**
 * Coordinates project persistence callbacks around FileManager.
 *
 * FileManager still owns rendering and file mutations. This controller owns the
 * runtime consequences of those mutations: debounced BrowserFS persistence,
 * persisted main-file option updates, realtime compile/diagram scheduling, and
 * editor-content mirroring back into the selected file.
 *
 * A save stays pending from the moment FileManager requests it until its
 * BrowserFS write completes. `flushPendingSaves()` writes the debounced ones
 * at once, and `pendingTextContents()` lists them, so the page can secure
 * them before it is hidden or unloaded (see PageLifecycleController).
 */
export class ProjectRuntimeController {
    private readonly compileOptions: FaustEditorCompileOptions;
    private readonly audioEnv: FaustEditorAudioEnv;
    private readonly projectPersistence: ProjectPersistence;
    private readonly alertController: AlertController;
    private readonly saveEditorParams: () => void;
    private readonly runDsp: (code: string) => Promise<{ success: boolean; error?: Error }>;
    private readonly updateDiagram: (code: string) => { success: boolean; error?: Error };
    private readonly onDiskSave?: (fileName: string, content: string | Uint8Array) => Promise<void>;
    private readonly onFileDelete?: (fileName: string) => void;
    private readonly saveTimeouts = new Map<string, number>();
    private readonly pendingSaves = new Map<string, PendingSave>();
    private realtimeCompileTimer: number;

    constructor(options: ProjectRuntimeControllerOptions) {
        this.compileOptions = options.compileOptions;
        this.audioEnv = options.audioEnv;
        this.projectPersistence = options.projectPersistence;
        this.alertController = options.alertController;
        this.saveEditorParams = options.saveEditorParams;
        this.runDsp = options.runDsp;
        this.updateDiagram = options.updateDiagram;
        this.onDiskSave = options.onDiskSave;
        this.onFileDelete = options.onFileDelete;
    }

    /**
     * Creates FileManager callback handlers with the existing runtime side
     * effects wired in.
     *
     * @param selectHandler callback used to display selected file content
     */
    createFileManagerHandlers(selectHandler: (fileName: string, content: string) => void) {
        return {
            selectHandler,
            saveHandler: (fileName: string, content: string | Uint8Array, mainCode: string, options?: SaveOptions) => this.saveFile(fileName, content, mainCode, options),
            deleteHandler: (fileName: string) => this.deleteFile(fileName),
            mainFileChangeHandler: (filename: string, mainCode: string) => this.changeMainFile(filename, mainCode)
        };
    }

    /**
     * Mirrors Monaco content changes into FileManager without reselecting the
     * file. FileManager then drives persistence through its save handler.
     */
    bindEditorContent(editor: EditorContentAdapter, fileManager: FileManager) {
        editor.getModel().onDidChangeContent(() => {
            fileManager.setValue(editor.getValue(), false);
        });
    }

    /**
     * Debounces project file writes and schedules realtime work for the latest
     * main file code.
     */
    private async persistFileNow(fileName: string, content: string | Uint8Array, options: SaveOptions = {}): Promise<void> {
        await this.projectPersistence.saveFile(fileName, content);
        if (!options.skipDiskSave && this.onDiskSave) await this.onDiskSave(fileName, content);
    }

    private saveFile(fileName: string, content: string | Uint8Array, mainCode: string, options: SaveOptions = {}) {
        clearTimeout(this.saveTimeouts.get(fileName));
        const pending: PendingSave = { content, options };
        this.pendingSaves.set(fileName, pending);
        if (options.immediate) {
            this.saveTimeouts.delete(fileName);
            this.scheduleRealtimeCompile(mainCode, 1000);
            return this.persistPending(fileName, pending);
        }
        const timeout = setTimeout(async () => {
            try {
                await this.persistPending(fileName, pending);
            } finally {
                if (this.saveTimeouts.get(fileName) === timeout) this.saveTimeouts.delete(fileName);
            }
        }, 1000);
        this.saveTimeouts.set(fileName, timeout);
        this.scheduleRealtimeCompile(mainCode, 1000);
    }

    /**
     * Writes one pending save and forgets it once written, unless a newer save
     * of the same file was requested meanwhile. Errors are shown and leave the
     * save pending.
     */
    private async persistPending(fileName: string, pending: PendingSave): Promise<void> {
        try {
            await this.persistFileNow(fileName, pending.content, pending.options);
            if (this.pendingSaves.get(fileName) === pending) this.pendingSaves.delete(fileName);
        } catch (e) {
            this.alertController.show(e instanceof Error ? e : String(e));
        }
    }

    /**
     * Writes every debounced save now instead of waiting for its timer.
     * Saves already being written are left to complete on their own.
     *
     * @returns a promise settled once the flushed writes have completed or
     *          failed (failures are shown, as for a timed save)
     */
    flushPendingSaves(): Promise<void> {
        const writes: Promise<void>[] = [];
        this.saveTimeouts.forEach((timeout, fileName) => {
            clearTimeout(timeout);
            const pending = this.pendingSaves.get(fileName);
            if (pending) writes.push(this.persistPending(fileName, pending));
        });
        this.saveTimeouts.clear();
        return Promise.all(writes).then(() => undefined);
    }

    /**
     * Lists the text of every save that has not reached BrowserFS yet, debounced
     * or being written. Binary (audio) content is left out: it is always saved
     * immediately and is too large for the localStorage journal.
     *
     * @returns pending text keyed by project file name
     */
    pendingTextContents(): Record<string, string> {
        const contents: Record<string, string> = {};
        this.pendingSaves.forEach(({ content }, fileName) => {
            if (typeof content === "string") contents[fileName] = content;
        });
        return contents;
    }

    /**
     * Removes deleted files from persistent BrowserFS storage.
     */
    private async deleteFile(fileName: string) {
        try {
            clearTimeout(this.saveTimeouts.get(fileName));
            this.saveTimeouts.delete(fileName);
            this.pendingSaves.delete(fileName);
            await this.projectPersistence.deleteFile(fileName);
            if (this.onFileDelete) this.onFileDelete(fileName);
        } catch (e) {
            this.alertController.show(e instanceof Error ? e : String(e));
        }
    }

    /**
     * Persists the selected main DSP file and refreshes realtime output.
     */
    private changeMainFile(filename: string, mainCode: string) {
        this.compileOptions.mainFile = filename;
        this.saveEditorParams();
        this.scheduleRealtimeCompile(mainCode, 100);
    }

    /**
     * Preserves legacy realtime behavior: active DSPs recompile, otherwise only
     * the diagram is refreshed.
     */
    private scheduleRealtimeCompile(mainCode: string, delay: number) {
        clearTimeout(this.realtimeCompileTimer);
        if (!this.compileOptions.realtimeCompile) return;
        this.realtimeCompileTimer = setTimeout(this.audioEnv.dsp ? this.runDsp : this.updateDiagram, delay, mainCode);
    }
}
