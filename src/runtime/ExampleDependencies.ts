import { extractFileRefs } from "../model/Perimeter";

/** A reference from one example file to another example file. */
export interface ExampleRef {
    /** The string as written in the source, e.g. `../dynamic/volume.dsp`. */
    literal: string;
    /** The referenced file's path in the examples tree. */
    path: string;
}

/** An example file to add to the project, with its references to other examples. */
export interface ExampleFile {
    path: string;
    code: string;
    refs: ExampleRef[];
}

/**
 * Resolves a reference written in the example at `fromPath` to a path in the
 * examples tree, the way Faust resolves a relative `component`, `import` or
 * `library` path against the directory of the file that contains it.
 *
 * @returns the normalized path, or null when it climbs above the tree root
 */
export function resolveExamplePath(fromPath: string, ref: string): string | null {
    const segments = fromPath.split("/").slice(0, -1);
    for (const part of ref.split("/")) {
        if (part === "" || part === ".") continue;
        if (part === "..") {
            if (!segments.length) return null;
            segments.pop();
        } else {
            segments.push(part);
        }
    }
    return segments.join("/");
}

/**
 * Collects an example and the other example files it uses through
 * `component`, `import` or `library`, transitively.
 *
 * The project is flat, so an example such as `misc/mixer.dsp`, which uses
 * `component("../dynamic/volume.dsp")`, only compiles if `volume.dsp` is
 * added to the project too and the reference is rewritten to that name (see
 * rewriteExampleRefs). A reference that does not resolve to a file of the
 * examples tree (`stdfaust.lib`, a soundfile label) is left to the compiler.
 *
 * @param mainPath path of the chosen example in the examples tree
 * @param fetchText reads an example file by path
 * @param isExample whether a path is a file of the examples tree
 * @returns the files to add, each after the files it uses, the chosen
 *          example last
 */
export async function collectExampleFiles(
    mainPath: string,
    fetchText: (path: string) => Promise<string>,
    isExample: (path: string) => boolean
): Promise<ExampleFile[]> {
    const ordered: ExampleFile[] = [];
    const seen = new Set<string>();
    const visit = async (path: string): Promise<void> => {
        if (seen.has(path)) return;
        seen.add(path);
        const code = await fetchText(path);
        const refs: ExampleRef[] = [];
        extractFileRefs(code).forEach((literal) => {
            const target = resolveExamplePath(path, literal);
            if (target && target !== path && isExample(target) && !refs.some(r => r.literal === literal)) refs.push({ literal, path: target });
        });
        // One after the other, so each file comes after the files it uses.
        await refs.reduce((previous, ref) => previous.then(() => visit(ref.path)), Promise.resolve());
        ordered.push({ path, code, refs });
    };
    await visit(mainPath);
    return ordered;
}

/**
 * Rewrites the references of an example file to the names its targets got in
 * the project.
 *
 * @param file the example file
 * @param nameOf project name given to a referenced example path
 * @returns the code, each `"literal"` replaced by `"name"` when they differ
 */
export function rewriteExampleRefs(file: ExampleFile, nameOf: (path: string) => string | undefined): string {
    return file.refs.reduce((code, ref) => {
        const name = nameOf(ref.path);
        return name && name !== ref.literal ? code.split(`"${ref.literal}"`).join(`"${name}"`) : code;
    }, file.code);
}
