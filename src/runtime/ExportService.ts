import JSZip from "jszip";
import type { FaustExportTargets } from "./types";
import { computeClosure } from "../model/Perimeter";

type ProjectZipOptions = {
    name: string;
    fileNames: string[];
    getValue: (fileName: string) => string | Uint8Array;
    mainCode: string;
};

type SourceFileOptions = {
    fileName: string;
    name: string;
    code: string;
};

type UploadOptions = {
    server: string;
    file: File;
    platform: string;
    arch: string;
    chaosStratusInstallerForAnyArch?: boolean;
};

/**
 * Time the Faust service has to list its targets. The list is small and
 * static: past this delay the service is treated as unreachable, instead of
 * leaving the export controls empty for as long as the browser waits.
 */
export const TARGETS_TIMEOUT_MS = 15000;

/**
 * Time the Faust service has to accept an upload. Compilation itself
 * (`/precompile`) is not bounded: a large program can take long to build.
 */
export const UPLOAD_TIMEOUT_MS = 60000;

/** How a request to the Faust service failed. */
export type FaustServiceFailure =
    | { kind: "timeout"; seconds: number }
    | { kind: "unreachable" }
    | { kind: "status"; status: number; statusText: string; detail: string };

/**
 * A request to the Faust service that failed for a reason the user can act
 * on: the service did not answer in time, could not be reached, or answered
 * with an error status. The message names the URL, for logs; the UI builds
 * its own sentence from `failure`.
 */
export class FaustServiceError extends Error {
    readonly url: string;
    readonly failure: FaustServiceFailure;

    constructor(url: string, failure: FaustServiceFailure, cause?: unknown) {
        super(FaustServiceError.describe(url, failure, cause));
        this.name = "FaustServiceError";
        this.url = url;
        this.failure = failure;
    }

    private static describe(url: string, failure: FaustServiceFailure, cause?: unknown) {
        switch (failure.kind) {
            case "timeout":
                return `${url} did not answer within ${failure.seconds} s`;
            case "unreachable":
                return `${url} could not be reached${cause instanceof Error ? ` (${cause.message})` : ""}`;
            default:
                return `${url} answered ${failure.status}${failure.statusText ? ` ${failure.statusText}` : ""}${failure.detail ? `: ${failure.detail}` : ""}`;
        }
    }
}

export type ExportResult = {
    shaKey: string;
    href: string;
    location?: string;
};

/**
 * Handles Faust service export operations without touching the editor DOM.
 *
 * The UI layer still owns modal state, selected platform controls, QR code
 * rendering, and error placement. This service owns the stable export protocol:
 * target discovery, project ZIP creation, file upload, target path resolution,
 * and `/precompile` polling for the current single-request behavior.
 */
export class ExportService {
    private readonly targetsTimeoutMs: number;
    private readonly uploadTimeoutMs: number;

    /**
     * @param options request time limits, in ms (tests shorten them)
     */
    constructor(options: { targetsTimeoutMs?: number; uploadTimeoutMs?: number } = {}) {
        this.targetsTimeoutMs = options.targetsTimeoutMs ?? TARGETS_TIMEOUT_MS;
        this.uploadTimeoutMs = options.uploadTimeoutMs ?? UPLOAD_TIMEOUT_MS;
    }

    /**
     * Fetches `url`, aborting when it has not answered within `timeoutMs`
     * (no limit when it is undefined).
     *
     * @throws a {@link FaustServiceError} when it timed out or the request
     *         could not be sent (network down, wrong address, CORS)
     */
    private async fetchWithin(url: string, timeoutMs?: number, init?: RequestInit): Promise<Response> {
        const controller = new AbortController();
        const timer = timeoutMs === undefined ? undefined : setTimeout(() => controller.abort(), timeoutMs);
        try {
            return await fetch(url, { ...init, signal: controller.signal });
        } catch (e) {
            if (controller.signal.aborted) throw new FaustServiceError(url, { kind: "timeout", seconds: Math.round(timeoutMs / 1000) });
            throw new FaustServiceError(url, { kind: "unreachable" }, e);
        } finally {
            clearTimeout(timer);
        }
    }

    /** Throws a {@link FaustServiceError} for a response with an error status, keeping its body as detail. */
    private static checkStatus(url: string, response: Response, body = "") {
        if (!response.ok) throw new FaustServiceError(url, { kind: "status", status: response.status, statusText: response.statusText, detail: body.trim() });
    }
    /**
     * Fetches the available export targets (platform → architectures) from the
     * Faust service.
     *
     * @param server base URL of the Faust service
     * @throws a {@link FaustServiceError} if the service responds with a
     *         non-OK status, cannot be reached, or does not answer within the
     *         targets time limit
     */
    async fetchTargets(server: string): Promise<FaustExportTargets> {
        const url = `${server}/targets`;
        const response = await this.fetchWithin(url, this.targetsTimeoutMs);
        ExportService.checkStatus(url, response);
        return response.json();
    }

    /**
     * Builds the ZIP accepted by faustservice: the computed perimeter of the
     * main DSP (imported libraries and soundfiles) plus a generated main DSP
     * with sanitized export declarations.
     *
     * Uses computeClosure so only files actually referenced by the main DSP
     * (transitively) are bundled — not "all .lib + all audio" (plan §7/I6).
     */
    async buildProjectZip(options: ProjectZipOptions): Promise<File> {
        const mainVirtualName = `${options.name}.dsp`;
        const fileNameSet = new Set(options.fileNames);

        const readText = (name: string): string | null => {
            if (name === mainVirtualName) return options.mainCode;
            const val = options.getValue(name);
            return typeof val === "string" ? val : null;
        };
        const isProjectLocal = (name: string) => name === mainVirtualName || fileNameSet.has(name);

        const { files } = computeClosure(mainVirtualName, readText, isProjectLocal);

        const zip = new JSZip();
        files.forEach((fileName) => {
            if (fileName === mainVirtualName) return; // replaced by generated main below
            zip.file(fileName, options.getValue(fileName));
        });
        zip.file(mainVirtualName, `declare filename "${mainVirtualName}";\ndeclare name "${options.name}";\n${options.mainCode}`);
        const blob = await zip.generateAsync({ type: "blob" });
        return new File([blob], `${options.name}.zip`);
    }

    /**
     * Builds the single expanded DSP file used by GUI Builder exports.
     */
    buildSourceFile(options: SourceFileOptions): File {
        return new File([`declare filename "${options.fileName}"; declare name "${options.name}"; ${options.code}`], options.fileName);
    }

    /**
     * Uploads an export file and triggers the matching faustservice target.
     *
     * @throws a {@link FaustServiceError} when the service cannot be reached,
     *         times out on the upload, or answers with an error status, and a
     *         plain Error with the service's text when it cannot build the target
     */
    async uploadAndPrecompile(options: UploadOptions): Promise<ExportResult> {
        const form = new FormData();
        form.append("file", options.file);
        const shaKey = await this.postFile(options.server, form);
        if (!shaKey.match(/^[0-9A-Fa-f]+$/)) throw new Error(shaKey);
        const target = this.resolveTarget(options.platform, options.arch, options.chaosStratusInstallerForAnyArch);
        const path = `${options.server}/${shaKey}/${options.platform}/${options.arch}`;
        const href = `${path}/${target}`;
        const precompileUrl = `${path}/precompile`;
        const precompile = await this.fetchWithin(precompileUrl);
        const result = await precompile.text();
        ExportService.checkStatus(precompileUrl, precompile, result);
        if (result !== "DONE") throw new Error(result);
        return { shaKey, href, location: precompile.headers.get("Location") || undefined };
    }

    /**
     * Keeps legacy target filename rules in one place.
     */
    resolveTarget(platform: string, arch: string, chaosStratusInstallerForAnyArch = false) {
        if (arch === "pwa" || arch === "pwa-poly") return "index.html";
        if (platform === "chaos-stratus" && (chaosStratusInstallerForAnyArch || arch === "effect-installer")) return "installer.sh";
        if (platform === "android") return "binary.apk";
        return "binary.zip";
    }

    /** POSTs the project form to `/filepost` and returns the SHA key body, throwing on a non-OK status. */
    private async postFile(server: string, form: FormData) {
        const url = `${server}/filepost`;
        const response = await this.fetchWithin(url, this.uploadTimeoutMs, { method: "POST", body: form });
        const text = await response.text();
        ExportService.checkStatus(url, response, text);
        return text;
    }
}
