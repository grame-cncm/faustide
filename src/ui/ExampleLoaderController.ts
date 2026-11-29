import type { FileManager } from "../FileManager";
import type { FaustEditorAudioEnv, FaustEditorCompileOptions } from "../runtime/types";
import { collectExampleFiles, rewriteExampleRefs } from "../runtime/ExampleDependencies";

type DirectoryTree = {
    path: string;
    name: string;
    size: number;
    type: "directory" | "file";
    children?: DirectoryTree[];
    extension?: string;
};

/** Largest height of an examples submenu, matching the stylesheet. */
const SUBMENU_MAX_HEIGHT = 300;
/** Space kept between a submenu and the window edges. */
const SUBMENU_MARGIN = 8;

/**
 * Places an examples submenu inside the window.
 *
 * A submenu opens beside its item and scrolls past SUBMENU_MAX_HEIGHT; one
 * opened near the bottom of the window used to run past it, so its last
 * examples could not be reached. The submenu is moved up by the overflow,
 * without going above the top margin, and its height is capped by the window.
 *
 * @param top window y of the submenu's top edge where it opens
 * @param contentHeight height of the submenu's full content
 * @param viewportHeight window height
 * @returns how far to move the submenu up, and its maximum height (px)
 */
export function fitSubmenu(top: number, contentHeight: number, viewportHeight: number) {
    const maxHeight = Math.max(0, Math.min(SUBMENU_MAX_HEIGHT, viewportHeight - 2 * SUBMENU_MARGIN));
    const height = Math.min(contentHeight, maxHeight);
    const overflow = top + height - (viewportHeight - SUBMENU_MARGIN);
    const shift = overflow > 0 ? Math.min(overflow, Math.max(0, top - SUBMENU_MARGIN)) : 0;
    return { shift, maxHeight };
}

type ExampleLoaderControllerOptions = {
    fileManager: FileManager;
    compileOptions: FaustEditorCompileOptions;
    audioEnv: FaustEditorAudioEnv;
    fetchResource?: typeof fetch;
    runDsp: (code: string) => Promise<{ success: boolean; error?: Error }>;
    updateDiagram: (code: string) => { success: boolean; error?: Error };
};

/**
 * Loads the static Faust examples index and imports selected examples.
 *
 * The controller owns the examples dropdown DOM, `examples.json` loading, and
 * selected-file import flow. It delegates project mutation to FileManager and
 * uses injected compile callbacks to preserve realtime recompilation behavior.
 */
export class ExampleLoaderController {
    private readonly fileManager: FileManager;
    private readonly compileOptions: FaustEditorCompileOptions;
    private readonly audioEnv: FaustEditorAudioEnv;
    private readonly fetchResource: typeof fetch;
    private readonly runDsp: (code: string) => Promise<{ success: boolean; error?: Error }>;
    private readonly updateDiagram: (code: string) => { success: boolean; error?: Error };
    /** Paths of the example files listed in `examples.json`. */
    private readonly examplePaths = new Set<string>();

    constructor(options: ExampleLoaderControllerOptions) {
        this.fileManager = options.fileManager;
        this.compileOptions = options.compileOptions;
        this.audioEnv = options.audioEnv;
        this.fetchResource = options.fetchResource || ((input, init) => fetch(input, init));
        this.runDsp = options.runDsp;
        this.updateDiagram = options.updateDiagram;
    }

    /**
     * Starts loading the examples tree and binds delegated clicks for examples.
     */
    bind() {
        this.loadExamplesMenu();
        $("#tab-examples").on("click", ".faust-example", e => this.loadExample(e));
    }

    /**
     * Fetches the static examples index and renders it into the dropdown.
     */
    private loadExamplesMenu() {
        this.fetchResource("./examples.json")
            .then(response => response.json())
            .then((tree: DirectoryTree) => {
                const $menu = $("#tab-examples");
                if (tree.children) tree.children.forEach(v => this.appendTreeItem(v, $menu));
            }).catch(() => undefined);
    }

    /**
     * Recursively appends files and submenus using the legacy Bootstrap markup.
     */
    private appendTreeItem(tree: DirectoryTree, $menu: JQuery<HTMLElement>) {
        if (tree.type === "file") {
            this.examplePaths.add(tree.path);
            const $item = $("<a>").addClass(["dropdown-item", "faust-example"]).attr("href", "#").text(tree.name).data("path", tree.path);
            $menu.append($item);
            return;
        }
        const $item = $("<div>").addClass(["dropright", "submenu"]);
        const $a = $("<a>").addClass(["dropdown-item", "dropdown-toggle", "submenu-toggle"]).attr("href", "#").text(tree.name);
        $a.on("click", (e) => {
            e.stopImmediatePropagation();
            e.preventDefault();
        });
        const $submenu = $("<div>").addClass("dropdown-menu");
        $item.append($a, $submenu);
        // The submenu is shown by the stylesheet on hover; place it once shown.
        $item.on("mouseenter", () => this.placeSubmenu($submenu[0]));
        tree.children.forEach(v => this.appendTreeItem(v, $submenu));
        $menu.append($item);
        $a.dropdown();
    }

    /**
     * Moves a just-opened submenu up and caps its height so that it stays
     * inside the window (see fitSubmenu).
     */
    private placeSubmenu(submenu: HTMLElement) {
        submenu.style.marginTop = "";
        const { shift, maxHeight } = fitSubmenu(submenu.getBoundingClientRect().top, submenu.scrollHeight, window.innerHeight);
        submenu.style.maxHeight = `${maxHeight}px`;
        submenu.style.marginTop = shift ? `${-shift}px` : "";
    }

    /**
     * Fetches a selected example file and imports it into the current project.
     */
    private loadExample(e: JQuery.ClickEvent) {
        e.preventDefault();
        e.stopPropagation();
        const path = $(e.currentTarget).data("path");
        const name = $(e.currentTarget).text();
        if (path) void this.importExample(path, name).catch(() => undefined);
        $("#tab-examples").dropdown("toggle");
    }

    /**
     * Imports an example together with the other example files it uses
     * through `component`, `import` or `library` (collectExampleFiles). Those
     * files are added first under their own names, and the references are
     * rewritten to the names they got, since the project is flat; the chosen
     * example is added last, so it ends up selected and main.
     */
    private async importExample(path: string, name: string) {
        const files = await collectExampleFiles(
            path,
            examplePath => this.fetchResource(examplePath).then(response => response.text()),
            examplePath => this.examplePaths.has(examplePath)
        );
        const names = new Map<string, string>();
        await files.reduce((previous, file) => previous.then(async () => {
            const fileName = this.sanitizeFileName(file.path === path ? name : file.path.slice(file.path.lastIndexOf("/") + 1));
            const code = rewriteExampleRefs(file, examplePath => names.get(examplePath));
            const savedName = this.fileManager.newFile(fileName, code, { persist: "manual" });
            names.set(file.path, savedName);
            await this.fileManager.persistFile(savedName, code, { immediate: true });
        }), Promise.resolve());
        this.recompileIfNeeded();
    }

    /**
     * Preserves realtime compile behavior after importing an example.
     */
    private recompileIfNeeded() {
        if (!this.compileOptions.realtimeCompile) return;
        if (this.audioEnv.dsp) this.runDsp(this.fileManager.mainCode);
        else this.updateDiagram(this.fileManager.mainCode);
    }

    /**
     * Applies the historical example filename sanitization.
     */
    private sanitizeFileName(fileName: string) {
        return fileName.replace(/[^a-zA-Z0-9_.]/g, "") || "untitled.dsp";
    }
}
