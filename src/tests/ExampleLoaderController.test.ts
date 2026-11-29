import { beforeEach, describe, expect, it, vi } from "vitest";
import { ExampleLoaderController, fitSubmenu } from "../ui/ExampleLoaderController";

const setupDom = () => {
    document.body.innerHTML = '<div id="tab-examples"></div>';
    ($.fn as any).dropdown = vi.fn(function dropdown() {
        return this;
    });
};

const createFileManager = () => ({
    mainCode: "process = _;",
    newFile: vi.fn((name: string) => name),
    persistFile: vi.fn(async () => undefined)
});

const createFetch = () => vi.fn(async (path: string) => {
    if (path === "./examples.json") {
        return {
            json: async () => ({
                type: "directory",
                name: "root",
                path: "",
                size: 0,
                children: [
                    { type: "file", name: "basic.dsp", path: "examples/basic.dsp", size: 1 },
                    {
                        type: "directory",
                        name: "synths",
                        path: "examples/synths",
                        size: 0,
                        children: [{ type: "file", name: "bad name!.dsp", path: "examples/synths/bad.dsp", size: 1 }]
                    }
                ]
            })
        };
    }
    return {
        text: async () => "imported = _;"
    };
});

const flushPromises = () => new Promise(resolve => setTimeout(resolve, 0));

describe("ExampleLoaderController", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        setupDom();
    });

    it("loads the examples tree into the dropdown menu", async () => {
        const fetchResource = createFetch();
        new ExampleLoaderController({
            fileManager: createFileManager() as any,
            compileOptions: { realtimeCompile: false } as any,
            audioEnv: {} as any,
            fetchResource: fetchResource as any,
            runDsp: vi.fn(),
            updateDiagram: vi.fn()
        }).bind();
        await flushPromises();

        expect($("#tab-examples .faust-example").length).toBe(2);
        expect($("#tab-examples .faust-example").eq(0).text()).toBe("basic.dsp");
        expect($("#tab-examples .submenu-toggle").text()).toBe("synths");
        expect(($.fn as any).dropdown).toHaveBeenCalled();
    });

    it("loads an example file and sanitizes the target file name", async () => {
        const fetchResource = createFetch();
        const fileManager = createFileManager();
        new ExampleLoaderController({
            fileManager: fileManager as any,
            compileOptions: { realtimeCompile: false } as any,
            audioEnv: {} as any,
            fetchResource: fetchResource as any,
            runDsp: vi.fn(),
            updateDiagram: vi.fn()
        }).bind();
        await flushPromises();

        $("#tab-examples .faust-example").eq(1).trigger("click");
        await flushPromises();

        expect(fetchResource).toHaveBeenCalledWith("examples/synths/bad.dsp");
        expect(fileManager.newFile).toHaveBeenCalledWith("badname.dsp", "imported = _;", { persist: "manual" });
        expect(fileManager.persistFile).toHaveBeenCalledWith("badname.dsp", "imported = _;", { immediate: true });
    });

    it("runs DSP after loading an example when realtime mode has an active DSP", async () => {
        const fetchResource = createFetch();
        const runDsp = vi.fn();
        new ExampleLoaderController({
            fileManager: createFileManager() as any,
            compileOptions: { realtimeCompile: true } as any,
            audioEnv: { dsp: {} } as any,
            fetchResource: fetchResource as any,
            runDsp,
            updateDiagram: vi.fn()
        }).bind();
        await flushPromises();

        $("#tab-examples .faust-example").eq(0).trigger("click");
        await flushPromises();

        expect(runDsp).toHaveBeenCalledWith("process = _;");
    });

    it("updates the diagram after loading an example when no DSP exists", async () => {
        const fetchResource = createFetch();
        const updateDiagram = vi.fn();
        new ExampleLoaderController({
            fileManager: createFileManager() as any,
            compileOptions: { realtimeCompile: true } as any,
            audioEnv: {} as any,
            fetchResource: fetchResource as any,
            runDsp: vi.fn(),
            updateDiagram
        }).bind();
        await flushPromises();

        $("#tab-examples .faust-example").eq(0).trigger("click");
        await flushPromises();

        expect(updateDiagram).toHaveBeenCalledWith("process = _;");
    });
    it("imports the example files an example uses and rewrites their paths", async () => {
        const sources: Record<string, string> = {
            "examples/misc/mixer.dsp": 'vol = component("../dynamic/volume.dsp");\nprocess = vol;',
            "examples/dynamic/volume.dsp": "process = *(0.5);"
        };
        const fetchResource = vi.fn(async (path: string) => {
            if (path === "./examples.json") {
                return {
                    json: async () => ({
                        type: "directory", name: "root", path: "", size: 0,
                        children: [
                            { type: "directory", name: "misc", path: "examples/misc", size: 0, children: [{ type: "file", name: "mixer.dsp", path: "examples/misc/mixer.dsp", size: 1 }] },
                            { type: "directory", name: "dynamic", path: "examples/dynamic", size: 0, children: [{ type: "file", name: "volume.dsp", path: "examples/dynamic/volume.dsp", size: 1 }] }
                        ]
                    })
                };
            }
            return { text: async () => sources[path] };
        });
        const fileManager = createFileManager();
        new ExampleLoaderController({
            fileManager: fileManager as any,
            compileOptions: { realtimeCompile: false } as any,
            audioEnv: {} as any,
            fetchResource: fetchResource as any,
            runDsp: vi.fn(),
            updateDiagram: vi.fn()
        }).bind();
        await flushPromises();

        $("#tab-examples .faust-example").filter((_i, a) => $(a).text() === "mixer.dsp").trigger("click");
        await flushPromises();
        await flushPromises();

        expect(fileManager.newFile.mock.calls.map(call => [call[0], call[1]])).toEqual([
            ["volume.dsp", "process = *(0.5);"],
            ["mixer.dsp", 'vol = component("volume.dsp");\nprocess = vol;']
        ]);
    });

    it("moves a submenu opened near the bottom up into the window", async () => {
        new ExampleLoaderController({
            fileManager: createFileManager() as any,
            compileOptions: { realtimeCompile: false } as any,
            audioEnv: {} as any,
            fetchResource: createFetch() as any,
            runDsp: vi.fn(),
            updateDiagram: vi.fn()
        }).bind();
        await flushPromises();
        const submenu = $("#tab-examples .submenu > .dropdown-menu")[0];
        // jsdom has no layout: place the submenu at y = 429 in a 600 px window
        // with 562 px of content, as measured on smartKeyboard.
        vi.spyOn(submenu, "getBoundingClientRect").mockReturnValue({ top: 429 } as DOMRect);
        Object.defineProperty(submenu, "scrollHeight", { configurable: true, value: 562 });
        vi.stubGlobal("innerHeight", 600);

        $("#tab-examples .submenu").trigger("mouseenter");

        expect(submenu.style.maxHeight).toBe("300px");
        expect(submenu.style.marginTop).toBe("-137px");
        vi.unstubAllGlobals();
    });
});

describe("fitSubmenu", () => {
    it("leaves a submenu that fits where it is", () => {
        expect(fitSubmenu(100, 200, 800)).toEqual({ shift: 0, maxHeight: 300 });
    });

    it("moves an overflowing submenu up by its overflow", () => {
        // 429 + 300 = 729, window bottom minus margin = 592.
        expect(fitSubmenu(429, 562, 600)).toEqual({ shift: 137, maxHeight: 300 });
    });

    it("never moves a submenu above the top margin and caps it by a small window", () => {
        expect(fitSubmenu(100, 1000, 200)).toEqual({ shift: 92, maxHeight: 184 });
    });
});
