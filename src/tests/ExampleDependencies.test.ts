import { describe, expect, it, vi } from "vitest";
import { collectExampleFiles, resolveExamplePath, rewriteExampleRefs } from "../runtime/ExampleDependencies";

describe("resolveExamplePath", () => {
    it("resolves a reference against the directory of the example", () => {
        expect(resolveExamplePath("examples/misc/mixer.dsp", "../dynamic/volume.dsp")).toBe("examples/dynamic/volume.dsp");
        expect(resolveExamplePath("examples/filtering/multibandFilter.dsp", "bandFilter.dsp")).toBe("examples/filtering/bandFilter.dsp");
        expect(resolveExamplePath("examples/a.dsp", "./b/../c.lib")).toBe("examples/c.lib");
    });

    it("refuses a reference that climbs above the tree root", () => {
        expect(resolveExamplePath("examples/a.dsp", "../../x.dsp")).toBeNull();
    });
});

describe("collectExampleFiles", () => {
    const tree: Record<string, string> = {
        "examples/misc/mixer.dsp": 'import("stdfaust.lib");\nvol = component("../dynamic/volume.dsp");\npan = component("../spat/panpot.dsp");\nprocess = vol : pan;',
        "examples/dynamic/volume.dsp": 'import("stdfaust.lib");\nprocess = *(hslider("v", 0, 0, 1, 0.1));',
        "examples/spat/panpot.dsp": 'import("stdfaust.lib");\nh = component("helper.dsp");\nprocess = h;',
        "examples/spat/helper.dsp": "process = _ <: _, _;",
        "examples/loop/a.dsp": 'b = component("b.dsp");\nprocess = b;',
        "examples/loop/b.dsp": 'a = component("a.dsp");\nprocess = _;'
    };
    const fetchText = vi.fn(async (path: string) => tree[path]);
    const isExample = (path: string) => path in tree;

    it("adds the files an example uses, each before its users, the example last", async () => {
        const files = await collectExampleFiles("examples/misc/mixer.dsp", fetchText, isExample);

        expect(files.map(f => f.path)).toEqual([
            "examples/dynamic/volume.dsp",
            "examples/spat/helper.dsp",
            "examples/spat/panpot.dsp",
            "examples/misc/mixer.dsp"
        ]);
        expect(files[3].refs).toEqual([
            { literal: "../dynamic/volume.dsp", path: "examples/dynamic/volume.dsp" },
            { literal: "../spat/panpot.dsp", path: "examples/spat/panpot.dsp" }
        ]);
    });

    it("leaves standard libraries to the compiler and fetches each file once", async () => {
        fetchText.mockClear();
        const files = await collectExampleFiles("examples/loop/a.dsp", fetchText, isExample);

        expect(files.map(f => f.path)).toEqual(["examples/loop/b.dsp", "examples/loop/a.dsp"]);
        expect(fetchText).toHaveBeenCalledTimes(2);
        expect(files.flatMap(f => f.refs.map(r => r.literal))).not.toContain("stdfaust.lib");
    });
});

describe("rewriteExampleRefs", () => {
    it("replaces each reference by the name its target got in the project", () => {
        const file = {
            path: "examples/misc/mixer.dsp",
            code: 'vol = component("../dynamic/volume.dsp");\nv2 = component("../dynamic/volume.dsp");\npan = component("panpot.dsp");',
            refs: [
                { literal: "../dynamic/volume.dsp", path: "examples/dynamic/volume.dsp" },
                { literal: "panpot.dsp", path: "examples/misc/panpot.dsp" }
            ]
        };
        const names: Record<string, string> = { "examples/dynamic/volume.dsp": "volume1.dsp", "examples/misc/panpot.dsp": "panpot.dsp" };

        expect(rewriteExampleRefs(file, path => names[path])).toBe('vol = component("volume1.dsp");\nv2 = component("volume1.dsp");\npan = component("panpot.dsp");');
    });
});
