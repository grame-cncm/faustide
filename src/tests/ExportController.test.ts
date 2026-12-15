import { beforeEach, describe, expect, it, vi } from "vitest";
import { FaustServiceError } from "../runtime/ExportService";
import { ExportController } from "../ui/ExportController";

const setupDom = () => {
    document.body.innerHTML = `
        <input id="export-server" />
        <div id="modal-export"></div>
        <input id="export-name" />
        <select id="export-platform"></select>
        <select id="export-arch"></select>
        <button id="export-download"></button>
        <a id="a-export-download"></a>
        <button id="export-submit"></button>
        <button class="btn-def-exp" disabled></button>
        <span id="def-exp-icon"></span>
        <span id="def-exp-loading"></span>
        <span id="export-loading"></span>
        <canvas id="qr-code"></canvas>
        <div id="export-error"></div>
    `;
};

const createFileManager = () => ({
    fileNames: ["main.dsp", "lib.lib"],
    mainCode: "process = _;",
    mainFileNameWithoutSuffix: "main",
    getValue: vi.fn((fileName: string) => fileName)
});

const createExportService = () => ({
    fetchTargets: vi.fn(async () => ({
        android: ["binary"],
        source: ["cplusplus", "c"]
    })),
    buildProjectZip: vi.fn(async () => new File(["zip"], "main.zip")),
    uploadAndPrecompile: vi.fn(async () => ({ href: "https://service/hash/source/cplusplus/binary.zip" }))
});

const bindController = async (overrides: Partial<ConstructorParameters<typeof ExportController>[0]> = {}) => {
    let server = "https://service";
    const options = {
        compileOptions: { exportPlatform: "source", exportArch: "cplusplus" },
        fileManager: createFileManager(),
        exportService: createExportService(),
        qrCode: { toCanvas: vi.fn() },
        getServer: () => server,
        setServer: vi.fn((value: string) => { server = value; }),
        saveEditorParams: vi.fn(),
        confirmTerms: vi.fn(async () => true),
        onError: vi.fn(),
        ...overrides
    };
    await new ExportController(options as any).bind();
    return options;
};

describe("ExportController", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        setupDom();
    });

    it("loads targets and binds export controls", async () => {
        const options = await bindController();

        expect(options.exportService.fetchTargets).toHaveBeenCalledWith("https://service");
        expect($("#export-platform option").map((i, e) => e.value).get()).toEqual(["android", "source"]);
        expect($("#export-platform").val()).toBe("source");
        expect($("#export-arch option").map((i, e) => e.value).get()).toEqual(["cplusplus", "c"]);
        expect($("#export-submit").prop("disabled")).toBe(false);
        expect($(".btn-def-exp").prop("disabled")).toBe(false);
    });

    it("updates architecture options when the platform changes", async () => {
        const options = await bindController();

        $("#export-platform").val("android").trigger("change");

        expect(options.compileOptions.exportPlatform).toBe("android");
        expect($("#export-arch option").map((i, e) => e.value).get()).toEqual(["binary"]);
        expect(options.saveEditorParams).toHaveBeenCalled();
    });

    it("exports the project and renders the QR code", async () => {
        const options = await bindController();
        const downloadClick = vi.fn();
        $("#a-export-download")[0].click = downloadClick;
        $("#export-name").val("bad name!");
        $("#export-platform").val("source");
        $("#export-arch").val("cplusplus");

        $("#export-submit").trigger("click");
        await vi.waitFor(() => expect(options.qrCode.toCanvas).toHaveBeenCalled());

        expect(options.exportService.buildProjectZip).toHaveBeenCalledWith({
            name: "badname",
            fileNames: ["main.dsp", "lib.lib"],
            getValue: expect.any(Function),
            mainCode: "process = _;"
        });
        expect(options.exportService.uploadAndPrecompile).toHaveBeenCalledWith({
            server: "https://service",
            file: expect.any(File),
            platform: "source",
            arch: "cplusplus"
        });
        expect($("#a-export-download").attr("href")).toBe("https://service/hash/source/cplusplus/binary.zip");
        expect(options.qrCode.toCanvas).toHaveBeenCalledWith($("#qr-code")[0], "https://service/hash/source/cplusplus/binary.zip");
    });

    it("clicks the generated download for default export", async () => {
        await bindController();
        const downloadClick = vi.fn();
        $("#a-export-download")[0].click = downloadClick;

        $(".btn-def-exp").trigger("click");
        await vi.waitFor(() => expect(downloadClick).toHaveBeenCalled());

        expect(downloadClick).toHaveBeenCalled();
    });

    it("sends nothing when the terms of use are declined", async () => {
        const options = await bindController({ confirmTerms: vi.fn(async () => false) });

        $("#export-submit").trigger("click");
        $(".btn-def-exp").trigger("click");
        await new Promise(resolve => setTimeout(resolve, 0));

        expect(options.confirmTerms).toHaveBeenCalledTimes(2);
        expect(options.exportService.buildProjectZip).not.toHaveBeenCalled();
        expect(options.exportService.uploadAndPrecompile).not.toHaveBeenCalled();
        expect(options.qrCode.toCanvas).not.toHaveBeenCalled();
    });

    it("reloads targets when the server changes", async () => {
        const options = await bindController();

        $("#export-server").val("https://other").trigger("change");
        await Promise.resolve();

        expect(options.setServer).toHaveBeenCalledWith("https://other");
        expect(options.exportService.fetchTargets).toHaveBeenCalledWith("https://other");
    });
    it("says in the modal when the targets cannot be loaded", async () => {
        const exportService = createExportService();
        exportService.fetchTargets.mockRejectedValueOnce(new FaustServiceError("https://service/targets", { kind: "timeout", seconds: 15 }));
        const options = await bindController({ exportService: exportService as any });

        expect($("#export-error").text()).toBe("The export service at service did not answer within 15 s. Check the server address, or try again later.");
        expect($("#export-error").css("display")).not.toBe("none");
        expect(options.onError).toHaveBeenCalled();
        expect($("#export-submit").prop("disabled")).toBe(true);
    });

    it("shows a failed export as text, with what the service answered", async () => {
        const exportService = createExportService();
        exportService.uploadAndPrecompile.mockRejectedValueOnce(new FaustServiceError("https://service/hash/web/wasm/precompile", {
            kind: "status", status: 500, statusText: "Internal Server Error", detail: "<b>unknown</b> architecture"
        }));
        await bindController({ exportService: exportService as any });

        $("#export-submit").trigger("click");
        await new Promise(resolve => setTimeout(resolve, 0));

        expect($("#export-error").text()).toBe("The export service at service answered 500 Internal Server Error: <b>unknown</b> architecture");
        expect($("#export-error b").length).toBe(0);
        expect($("#export-error").css("display")).not.toBe("none");
    });

    it("explains each kind of failure in one sentence", () => {
        const describe = (error: Error, server = "https://faustservice.inria.fr") => ExportController.describeError(server, error, "Export failed");

        expect(describe(new FaustServiceError("https://faustservice.inria.fr/targets", { kind: "unreachable" })))
            .toBe("Could not reach the export service at faustservice.inria.fr. Check the server address or your connection.");
        expect(describe(new FaustServiceError("https://faustservice.inria.fr/targets", { kind: "status", status: 503, statusText: "Service Unavailable", detail: "" })))
            .toBe("The export service at faustservice.inria.fr answered 503 Service Unavailable. Try again later.");
        expect(describe(new FaustServiceError("http://localhost:8080/targets", { kind: "timeout", seconds: 15 }), "http://localhost:8080"))
            .toBe("The export service at localhost:8080 did not answer within 15 s. Check the server address, or try again later.");
        expect(describe(new FaustServiceError("not a url/targets", { kind: "unreachable" }), "not a url"))
            .toBe("Could not reach the export service at not a url. Check the server address or your connection.");
        expect(describe(new Error("ERROR: compilation failed"))).toBe("Export failed: ERROR: compilation failed");
    });

    it("clears the error once another server answers", async () => {
        const exportService = createExportService();
        exportService.fetchTargets.mockRejectedValueOnce(new Error("down"));
        await bindController({ exportService: exportService as any });

        $("#export-server").val("https://other").trigger("change");
        await new Promise(resolve => setTimeout(resolve, 0));

        expect($("#export-error").css("display")).toBe("none");
        expect($("#export-platform option").length).toBe(2);
    });
});
