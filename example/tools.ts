import { encodeBase64 } from "@std/encoding";

/**
 * Get the current ambient temperature.
 * @toolbelt
 */
export async function temperature(): Promise<number> {
    await new Promise((r) => setTimeout(r, 1000));
    return 27.2;
}

/**
 * Add a new flash card. `sideA` is for front side, `sideB` is for the back side. Each side can have alternative words
 * of similar meaning.
 * @toolbelt
 * @param cards A list of flash cards to add
 */
export async function addFlashCard(cards: { sideA: string[]; sideB: string[] }[]): Promise<void> {
    using file = await Deno.open("flash-cards.txt", { append: true, create: true });

    for (const { sideA, sideB } of cards) {
        const data = JSON.stringify({ sideA, sideB });
        const encoder = new TextEncoder();
        file.write(encoder.encode(data + "\n"));
    }
}

/**
 * Generate a random number from 1 to 100
 * @toolbelt
 */
export function random(): number {
    return Math.floor(1 + Math.random() * 100);
}

/**
 * Load script as JavaScript module and run `main()` function (`main` must be exported - something like `export async
 * function main() { return 42; }`).
 * @toolbelt
 * @protected
 * @param script The code of script to execute
 */
export async function execJS(script: string): Promise<unknown> {
    const module = await import("data:text/javascript;base64," + encodeBase64(script));
    if (!module["main"]) throw new Error("main() function is not exported");
    return module["main"]() ?? "Warning: main() does not return anything! You might want to add `return` statement...";
}

/**
 * Get current time in ISO format
 * @toolbelt
 */
export function clock(): string {
    return new Date().toISOString();
}

/**
 * Write something to LLM's journal (OLD DATA WILL BE ERASED!!!)
 * @toolbelt
 * @param text The text to write to journal
 */
export async function writeJournal(text: string): Promise<void> {
    await Deno.writeTextFile("journal.txt", text);
}

/**
 * Read the LLM's journal
 * @toolbelt
 */
export async function readJournal(): Promise<string> {
    return await Deno.readTextFile("journal.txt");
}
