import { describe, expect, it } from "vitest";
import { signatureHelp } from "../monaco-faust/signatureHelp";

const docs = {
    "ba.pulsen": { name: "pulsen", path: ["ba"], doc: "#### Usage\n\n```\npulsen(n,p) : _\n```" },
    "fi.lowpass": { name: "lowpass", path: ["fi"], doc: "### Usage\n```faust\n_ : lowpass(N,fc) : _\n```" },
    "ba.selector": { name: "selector", path: ["ba"], doc: "### Usage\n```\nselector(I,N)\nselector(2,4)\n```" }
};

describe("signatureHelp", () => {
    it("shows the first parameter of a documented call", () => {
        const hint = signatureHelp(docs, "process = ba.pulsen(");
        expect(hint?.signatures[0].label).toBe("ba.pulsen(n, p)");
        expect(hint?.activeParameter).toBe(0);
    });

    it.each([
        "ba.pulsen(min(1, 2),",
        'ba.pulsen(button("a,b"),',
        "ba.pulsen(1 /* ,(\n */ ,",
        "ba.pulsen(1, // ,(\n",
        "ba.pulsen(1, fi.lowpass(2,400)"
    ])("keeps the outer parameter in %s", (source) => {
        const hint = signatureHelp(docs, source);
        expect(hint?.signatures[0].parameters[hint.activeParameter].label).toBe("p");
    });

    it.each([" /* note */ ", " // note\n"])("allows a comment before the opening parenthesis: %j", (gap) => {
        const call = "ba.pulsen" + gap + "(";
        expect(signatureHelp(docs, call)?.activeParameter).toBe(0);
        expect(signatureHelp(docs, call + "1,")?.activeParameter).toBe(1);
    });

    it("keeps a dotted name without a call separate from a later signature", () => {
        const hint = signatureHelp(docs, "first = os.osc; process = ba.pulsen (1,");
        expect(hint?.activeParameter).toBe(1);
    });

    it("selects the nested call", () => {
        const hint = signatureHelp(docs, "ba.pulsen(1, fi.lowpass(2,");
        expect(hint?.signatures[0].parameters[hint.activeParameter].label).toBe("fc");
    });

    it.each([
        ["ba.pulsen((1 + ", "n"],
        ["ba.pulsen(1 + (", "n"],
        ["ba.pulsen(1, (440 * ", "p"],
        ["ba.pulsen(1, (2, 3", "p"],
        ["ba.pulsen(fi.lowpass(2, (400 * ", "fc"]
    ])("preserves active call inside grouping parentheses for %s", (source, expected) => {
        const hint = signatureHelp(docs, source);
        expect(hint?.signatures[0].parameters[hint.activeParameter].label).toBe(expected);
    });

    it("keeps undocumented nested calls suppressed even inside grouping parentheses", () => {
        expect(signatureHelp(docs, "ba.pulsen(1, foo((2 + ")).toBeNull();
    });

    it.each([
        "ba.selector(", "zz.unknown(", "pulsen(", "ba.pulsen(1, foo(",
        "ba.pulsen(1, 2)", "ba.pulsen(1, 2,", "ba.pulsen(1, // comment",
        "ba.pulsen(1, /*", 'ba.pulsen("', "ba.pulsen /* note */ + ("
    ])("suppresses hints for %s", (source) => {
        expect(signatureHelp(docs, source)).toBeNull();
    });
});
