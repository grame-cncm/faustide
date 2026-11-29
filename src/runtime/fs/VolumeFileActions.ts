// Volume open/save orchestration — the logic that used to live inline in the
// composition root (index.ts) as VolumeBrowserController callbacks.
//
// Three user actions are covered:
//   - openFromVolume         open a file picked in the volume browser
//   - pickAndImportDeviceFile import a file from the local device (OS picker)
//   - saveBundleToVolume      Save As: write the main DSP's perimeter closure
//
// Kept as functions taking narrow structural dependencies (same style as
// DroppedDiskFileTracking.ts) so they are unit-testable without a real
// FileManager, DiskVolume, or DOM.

import { ProjectModel } from "../../model/ProjectModel";
import { computeClosure } from "../../model/Perimeter";
import { writeBundleToDir } from "./BundleWriter";
import { fsAccessAvailable, openDecision, pickImportableFileHandles } from "./FileAccess";
import { handleExistingDiskFile } from "./DroppedDiskFileTracking";
import type { DiskVolume } from "./DiskVolume";
import type { Volume, VolumeEntry } from "./Volume";

/** The slice of FileManager these actions depend on (structural typing). */
export interface VolumeActionsFileManager {
    readonly fileNames: string[];
    readonly mainFileName: string;
    getValue(fileName?: string): string | Uint8Array;
    newFile(
        fileName: string,
        content: string | Uint8Array,
        options?: { persist?: "immediate" | "debounced" | "manual" }
    ): string;
    persistFile(fileName: string, content: string | Uint8Array, options?: { immediate?: boolean }): Promise<void>;
    setDiskTracked(fileName: string, tracked: boolean): void;
    select(fileName: string): void;
    deleteFile(fileName: string): void;
}

/** The slice of DiskOriginTracker these actions depend on. */
export interface VolumeActionsDiskTracker {
    findLibraryName(vol: DiskVolume, path: string): string | null;
    track(libraryName: string, vol: DiskVolume, path: string): void;
}

/**
 * Builds the error reported when a picked/dropped file cannot be read: it
 * names the file and keeps the browser's reason when there is one.
 */
function fileReadError(fileName: string, cause?: unknown): Error {
    const reason = cause instanceof Error && cause.message ? `: ${cause.message}` : "";
    return new Error(`Could not read "${fileName}"${reason}`);
}

/**
 * Reads a picked/dropped File into text or raw bytes depending on its
 * extension, tolerating browsers (or tests) without `File.text()` /
 * `File.arrayBuffer()` by falling back to FileReader.
 *
 * Audio detection is delegated to ProjectModel.isAudioFile — the single source
 * of truth for the audio-extension set.
 *
 * @param file the file to read
 * @returns the text, or the bytes of an audio file
 * @throws an Error naming the file when the browser cannot read it (the file
 *         was moved, deleted, or is not readable); it never resolves with
 *         empty content in place of the file
 */
export function readPickedFileContent(file: File): Promise<string | Uint8Array> {
    const audio = ProjectModel.isAudioFile(file.name);
    let content: Promise<string | Uint8Array>;
    if (audio && typeof file.arrayBuffer === "function") {
        content = file.arrayBuffer().then(buffer => new Uint8Array(buffer));
    } else if (!audio && typeof file.text === "function") {
        content = file.text();
    } else {
        content = new Promise<string | Uint8Array>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(audio
                ? new Uint8Array(reader.result as ArrayBuffer)
                : (reader.result ? reader.result.toString() : ""));
            reader.onerror = () => reject(reader.error);
            if (audio) reader.readAsArrayBuffer(file);
            else reader.readAsText(file);
        });
    }
    return content.catch((cause) => { throw fileReadError(file.name, cause); });
}

/** A file read by readPickedFiles together with its content. */
export interface PickedFileContent {
    file: File;
    content: string | Uint8Array;
    /** Position of the file in the list given to readPickedFiles. */
    index: number;
}

/**
 * Lays saved names out at the positions of their files in the original drop,
 * leaving a hole for each file that could not be read, as
 * captureDroppedFileHandles expects.
 *
 * @param fileCount number of files dropped
 * @param read the readable files, as returned by readPickedFiles
 * @param savedNames the saved name of each entry of `read`
 * @returns one entry per dropped file, `undefined` where nothing was saved
 */
export function savedNamesInDropOrder(
    fileCount: number,
    read: PickedFileContent[],
    savedNames: string[]
): Array<string | undefined> {
    const names = new Array<string | undefined>(fileCount).fill(undefined);
    read.forEach(({ index }, i) => { names[index] = savedNames[i]; });
    return names;
}

/**
 * Reads several picked/dropped files concurrently, keeping those that could
 * be read: one unreadable file does not discard the others.
 *
 * @param files the files, in drop order
 * @param read the per-file reader (readPickedFileContent by default)
 * @returns the readable files with their content and position, in drop
 *          order, and one Error per file that could not be read
 */
export async function readPickedFiles(
    files: File[],
    read: (file: File) => Promise<string | Uint8Array> = readPickedFileContent
): Promise<{ read: PickedFileContent[]; errors: Error[] }> {
    const results = await Promise.allSettled(files.map(read));
    const readFiles: PickedFileContent[] = [];
    const errors: Error[] = [];
    results.forEach((result, index) => {
        if (result.status === "fulfilled") readFiles.push({ file: files[index], content: result.value, index });
        else errors.push(result.reason instanceof Error ? result.reason : fileReadError(files[index].name, result.reason));
    });
    return { read: readFiles, errors };
}

/** Add `content` to the Library under a fresh name and persist it immediately. */
async function importContent(
    fileManager: Pick<VolumeActionsFileManager, "newFile" | "persistFile">,
    name: string,
    content: string | Uint8Array
): Promise<string> {
    const savedName = fileManager.newFile(name, content, { persist: "manual" });
    await fileManager.persistFile(savedName, content, { immediate: true });
    return savedName;
}

export interface OpenFromVolumeDeps {
    fileManager: VolumeActionsFileManager;
    diskTracker: VolumeActionsDiskTracker;
    /** Invoked when a local Library copy clashes with the mounted file. */
    onLocalConflict?: (fileName: string) => void;
    /** Invoked after a mounted disk file has been linked to a Library file. */
    onDiskTracked?: (fileName: string) => void | Promise<void>;
}

/**
 * Open a file selected in the volume browser.
 *
 * Native Faust files (.dsp / .lib) from a Disk volume are opened in place: the
 * disk origin is recorded so later edits write back to disk (green indicator).
 * An already-open origin short-circuits via handleExistingDiskFile. All other
 * files are import-copied into the Library.
 */
export async function openFromVolume(deps: OpenFromVolumeDeps, vol: Volume, entry: VolumeEntry): Promise<void> {
    const { fileManager, diskTracker, onLocalConflict, onDiskTracked } = deps;
    const inPlace = vol.kind === "disk" && openDecision(entry.name) === "open-in-place";
    if (inPlace && handleExistingDiskFile(fileManager, diskTracker, vol as DiskVolume, entry.path, entry.name, {
        onLocalConflict
    })) return;

    const content = await vol.readText(entry.path);
    const savedName = await importContent(fileManager, entry.name, content);
    if (inPlace) {
        diskTracker.track(savedName, vol as DiskVolume, entry.path);
        fileManager.setDiskTracked(savedName, true);
        await onDiskTracked?.(savedName);
    }
}

export interface ImportDeviceFileDeps {
    fileManager: Pick<VolumeActionsFileManager, "newFile" | "persistFile">;
    /** Invoked when the chosen file cannot be read; nothing is imported then. */
    onReadError?: (error: Error) => void;
}

/**
 * Import files from the local device.
 *
 * Uses the Chromium File System Access picker when available, otherwise falls
 * back to a transient `<input type=file>`; both accept several files. Each file
 * is read with readPickedFileContent and added to the Library, in the order
 * picked; a file that cannot be read is reported through `deps.onReadError`
 * and the others are still imported.
 */
export async function pickAndImportDeviceFile(deps: ImportDeviceFileDeps): Promise<void> {
    const importFile = async (name: string, getFile: () => Promise<File>) => {
        let content: string | Uint8Array;
        try {
            content = await readPickedFileContent(await getFile().catch((cause) => { throw fileReadError(name, cause); }));
        } catch (error) {
            // Both rejections above are Errors built by fileReadError.
            deps.onReadError?.(error as Error);
            return;
        }
        await importContent(deps.fileManager, name, content);
    };
    // One after the other, so the files are added in the order picked.
    const importInOrder = (files: { name: string; getFile: () => Promise<File> }[]) =>
        files.reduce((previous, f) => previous.then(() => importFile(f.name, f.getFile)), Promise.resolve());
    if (fsAccessAvailable()) {
        const handles = await pickImportableFileHandles();
        await importInOrder(handles.map(handle => ({ name: handle.name, getFile: () => handle.getFile() })));
        return;
    }
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.addEventListener("change", async () => {
        await importInOrder(Array.from(input.files || []).map(file => ({ name: file.name, getFile: async () => file })));
    });
    input.click();
}

export interface SaveBundleDeps {
    fileManager: Pick<VolumeActionsFileManager, "fileNames" | "mainFileName" | "getValue">;
}

/**
 * Save As: write the main DSP and its perimeter closure (imported libraries,
 * components, soundfiles) into `folderPath` inside a Disk volume.
 *
 * No-op for volumes that cannot create file handles (e.g. the Library, not yet
 * supported as a Save As target). When `name` ends in `.dsp`, the main file is
 * renamed to `name` in the written bundle; dependencies keep their own names.
 */
export async function saveBundleToVolume(
    deps: SaveBundleDeps,
    vol: Volume,
    folderPath: string,
    name: string
): Promise<void> {
    const diskVol = vol as DiskVolume;
    if (!diskVol.createFileHandle) return;
    const { fileManager } = deps;
    const mainFile = fileManager.mainFileName;
    const fileNameSet = new Set(fileManager.fileNames);
    const readText = (n: string): string | null => {
        const val = fileManager.getValue(n);
        return typeof val === "string" ? val : null;
    };
    const { files } = computeClosure(mainFile, readText, n => fileNameSet.has(n));
    const bundle = new Map<string, string>();
    files.forEach((f) => {
        const text = readText(f);
        if (text !== null) bundle.set(name.endsWith(".dsp") && f === mainFile ? name : f, text);
    });
    await writeBundleToDir(diskVol, folderPath, bundle);
}
