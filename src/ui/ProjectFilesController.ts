import type JSZip from "jszip";
import type { FileManager } from "../FileManager";
import type { FaustEditorAudioEnv, FaustEditorCompileOptions } from "../runtime/types";
import { ProjectModel } from "../model/ProjectModel";
import { captureDroppedFileHandles, type DroppedFileHandleCallback } from "../runtime/fs/FileAccess";
import { readPickedFileContent, readPickedFiles, savedNamesInDropOrder } from "../runtime/fs/VolumeFileActions";

type ProjectFilesControllerOptions = {
    fileManager: FileManager;
    compileOptions: FaustEditorCompileOptions;
    audioEnv: FaustEditorAudioEnv;
    createZip: () => JSZip;
    /** Reads a dropped file; defaults to readPickedFileContent (audio as bytes, the rest as text). */
    readFile?: (file: File) => Promise<string | Uint8Array>;
    runDsp: (code: string) => Promise<{ success: boolean; error?: Error }>;
    updateDiagram: (code: string) => { success: boolean; error?: Error };
    /** Called after a drag-and-drop save with the FS handle of the source file (Chrome only). */
    onDroppedFileHandle?: DroppedFileHandleCallback;
    /** Called once per dropped file that could not be read. */
    onReadError?: (error: Error) => void;
};

/**
 * Binds local project file import/export controls.
 *
 * This controller owns browser file input, editor drag-and-drop, and project
 * ZIP download behavior while delegating project mutations to FileManager and
 * recompilation decisions to injected runtime callbacks.
 */
export class ProjectFilesController {
    private readonly fileManager: FileManager;
    private readonly compileOptions: FaustEditorCompileOptions;
    private readonly audioEnv: FaustEditorAudioEnv;
    private readonly createZip: () => JSZip;
    private readonly readFile: (file: File) => Promise<string | Uint8Array>;
    private readonly runDsp: (code: string) => Promise<{ success: boolean; error?: Error }>;
    private readonly updateDiagram: (code: string) => { success: boolean; error?: Error };
    private readonly onDroppedFileHandle?: (savedName: string, handle: FileSystemFileHandle) => void;
    private readonly onReadError?: (error: Error) => void;

    constructor(options: ProjectFilesControllerOptions) {
        this.fileManager = options.fileManager;
        this.compileOptions = options.compileOptions;
        this.audioEnv = options.audioEnv;
        this.createZip = options.createZip;
        this.readFile = options.readFile || readPickedFileContent;
        this.runDsp = options.runDsp;
        this.updateDiagram = options.updateDiagram;
        this.onDroppedFileHandle = options.onDroppedFileHandle;
        this.onReadError = options.onReadError;
    }

    /**
     * Connects toolbar buttons, hidden file input, download link behavior, and
     * editor drag-and-drop listeners.
     */
    bind() {
        $("#btn-save").on("click", () => this.saveZip());
        $("#a-save").on("click", e => e.stopPropagation());
        $("#a-docs").on("click", e => e.stopPropagation());
        this.bindEditorDrop();
    }

    /**
     * Reads dropped files concurrently, then appends them in drop order.
     * Audio files are read as bytes, so their content survives the import,
     * and they do not trigger a recompilation: they change no Faust source.
     * A file that cannot be read is reported through `onReadError` and left
     * out; the other files are still imported.
     *
     * @returns one saved name per dropped file, in drop order, `undefined` for
     *          a file that could not be read
     */
    private async importFiles(files: File[]): Promise<Array<string | undefined>> {
        const { read: imports, errors } = await readPickedFiles(files, this.readFile);
        errors.forEach(error => this.onReadError?.(error));
        const savedNames = imports.map(({ file, content }) => {
            const savedName = this.fileManager.newFile(this.sanitizeFileName(file.name), content, { persist: "manual" });
            if (!ProjectModel.isAudioFile(file.name)) this.recompileIfNeeded();
            return savedName;
        });
        await Promise.all(imports.map(({ content }, index) => this.fileManager.persistFile(savedNames[index], content, { immediate: true })));
        return savedNamesInDropOrder(files.length, imports, savedNames);
    }

    /**
     * Serializes all FileManager entries into a downloadable project ZIP.
     */
    private async saveZip() {
        const zip = this.createZip();
        this.fileManager.fileNames.forEach(n => zip.file(n, this.fileManager.getValue(n)));
        const blob = await zip.generateAsync({ type: "blob" });
        const uri = URL.createObjectURL(blob);
        $("#a-save").attr({ href: uri, download: `${this.fileManager.mainFileNameWithoutSuffix}.zip` })[0].click();
        setTimeout(() => URL.revokeObjectURL(uri), 5000);
    }

    /**
     * Binds the central editor drop target and overlay visibility behavior.
     */
    private bindEditorDrop() {
        $("#top").on("dragenter dragover", (e) => {
            const event = e.originalEvent as DragEvent;
            if (event.dataTransfer && event.dataTransfer.items.length && event.dataTransfer.items[0].kind === "file") {
                e.preventDefault();
                e.stopPropagation();
                $("#editor-overlay").show();
            }
        });
        $("#editor-overlay").on("dragleave dragend", (e) => {
            e.preventDefault();
            e.stopPropagation();
            $(e.currentTarget).hide();
        });
        $("#editor-overlay").on("dragenter dragover", (e) => {
            e.preventDefault();
            e.stopPropagation();
        });
        $("#editor-overlay").on("drop", e => this.dropFile(e));
    }

    /**
     * Handles a file dropped onto the editor overlay: imports it as a project
     * file and (Chromium only) flags it as disk-tracked when it came from a
     * mounted folder.
     */
    private async dropFile(e: JQuery.DropEvent) {
        $(e.currentTarget).hide();
        const event = e.originalEvent as DragEvent;
        if (!event.dataTransfer || !event.dataTransfer.files.length) return;
        e.preventDefault();
        e.stopPropagation();
        // Must capture the source handle before the first await (see helper).
        const resolveDiskHandles = captureDroppedFileHandles(event.dataTransfer, this.onDroppedFileHandle);
        const savedNames = await this.importFiles(Array.from(event.dataTransfer.files));
        await resolveDiskHandles(savedNames);
    }

    /**
     * Preserves realtime compile behavior after importing a project file.
     */
    private recompileIfNeeded() {
        if (!this.compileOptions.realtimeCompile) return;
        if (this.audioEnv.dsp) this.runDsp(this.fileManager.mainCode);
        else this.updateDiagram(this.fileManager.mainCode);
    }

    /**
     * Keeps imported filenames compatible with the project file model.
     */
    private sanitizeFileName(fileName: string) {
        return fileName.replace(/[^a-zA-Z0-9_.]/g, "") || "untitled.dsp";
    }
}
