/**
 * Read the content of the directory
 * @toolbelt
 * @param path Path to directory
 */
export async function readDir(path: string): Promise<string[]> {
    const result: string[] = [];

    for await (const entry of Deno.readDir(path)) {
        result.push(entry.name);
    }

    return result;
}

/**
 * Read the content of (or part of) the file
 * @toolbelt
 * @param path Path to file
 */
export async function readFile(path: string): Promise<string> {
    return await Deno.readTextFile(path);
}
