import type { languages } from "monaco-editor";
import type { TFaustDocs } from "./Faust2Doc";

/** Find the innermost call before the cursor, ignoring delimiters in strings and comments. */
const activeCall = (source: string) => {
    const stack: { name: string; index: number }[] = [];
    const tokens = /"(?:\\.|[^"\\])*"|\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/|\/\*|[\w.]+|\S/g;
    let previous = "";
    let match: RegExpExecArray;
    while ((match = tokens.exec(source))) {
        const token = match[0];
        if (token === '"' || token === "/*" || (token.startsWith("//") && !token.endsWith("\n"))) return null;
        if (token.startsWith("//") || token.startsWith("/*")) continue;
        if (token === "(") stack.push({ name: /^[A-Za-z_][\w.]*$/.test(previous) ? previous : "", index: 0 });
        else if (token === ")") stack.pop();
        else if (token === "," && stack.length) stack[stack.length - 1].index++;
        previous = token;
    }
    for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].name) return stack[i];
    }
    return undefined;
};

/**
 * Resolve a qualified library call from a single unambiguous Usage example.
 * @param docs standard library documentation already loaded for hover
 * @param source editor text up to the cursor
 * @returns parameter hints or null when the documented call is unclear
 */
export const signatureHelp = (docs: TFaustDocs, source: string): languages.SignatureHelp | null => {
    const call = activeCall(source);
    if (!call || !call.name.includes(".")) return null;
    const entry = docs[call.name];
    if (!entry) return null;
    const usage = entry.doc.match(/^#+\s+Usage\s*\n```[^\n]*\n([\s\S]*?)^```/im);
    if (!usage) return null;
    const examples = usage[1].match(/[\w.]+\s*\([^()]*\)/g) || [];
    const name = call.name.split(".").pop();
    const candidates = examples.filter((example) => {
        const key = example.split("(")[0].trim();
        return key === name || key === call.name;
    });
    if (candidates.length !== 1) return null;
    const example = candidates[0];
    const args = example.slice(example.indexOf("(") + 1, -1).split(",").map(arg => arg.trim());
    if (call.index >= args.length || !args.every(arg => /^[A-Za-z_]\w*$/.test(arg))) return null;
    return {
        signatures: [{ label: call.name + "(" + args.join(", ") + ")", parameters: args.map(label => ({ label })) }],
        activeSignature: 0,
        activeParameter: call.index
    };
};
