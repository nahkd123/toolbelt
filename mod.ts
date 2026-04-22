import ts from "typescript";
import ollama, { type Message } from "ollama";
import type { Tool as OllamaTool, ToolCall } from "ollama";
import { parseArgs } from "@std/cli";
import { parse as parsePath, resolve } from "@std/path";

export interface Config {
    tools: string[];
}

export interface Tool {
    name: string;
    description?: string;
    parameters: OllamaTool["function"]["parameters"];
    protected: boolean;
    callback: (parameters: Record<string, unknown>) => Promise<ToolResult>;
}

export type ToolResult =
    | { type: "success"; result: unknown }
    | { type: "failed"; message: string };

export function typeNodeToSchema(node: ts.TypeNode): unknown {
    switch (node.kind) {
        case ts.SyntaxKind.StringKeyword:
            return { type: "string" };
        case ts.SyntaxKind.NumberKeyword:
            return { type: "number" };
        case ts.SyntaxKind.BooleanKeyword:
            return { type: "boolean" };
        case ts.SyntaxKind.ArrayType:
            return {
                type: "array",
                items: typeNodeToSchema((node as ts.ArrayTypeNode).elementType),
            };
        case ts.SyntaxKind.TypeLiteral:
            return {
                type: "object",
                properties: Object.fromEntries((node as ts.TypeLiteralNode).members
                    .map((member) => [
                        (member.name as ts.Identifier).text,
                        typeNodeToSchema((member as ts.PropertySignature).type!),
                    ])),
                required: (node as ts.TypeLiteralNode).members
                    .filter((member) => !member.questionToken)
                    .map((member) => (member.name as ts.Identifier).text),
            };
        default:
            return {};
    }
}

export async function loadToolsFrom(path: string): Promise<Tool[]> {
    const sourceText = await Deno.readTextFile(path);
    const source = ts.createSourceFile(path, sourceText, ts.ScriptTarget.Latest);
    const module = await import(resolve(path));
    const namespace = parsePath(path).name;
    const root = source.getChildren(source).find((node) => node.kind == ts.SyntaxKind.SyntaxList);
    const tools: Tool[] = [];
    if (root?.kind != ts.SyntaxKind.SyntaxList) return [];

    for (const node of root.getChildren(source)) {
        if (node.kind != ts.SyntaxKind.FunctionDeclaration) continue;
        const funcDecl = node as ts.FunctionDeclaration;
        const funcName = funcDecl.name?.text;
        const exportable = funcDecl.modifiers?.some((mod) => mod.kind == ts.SyntaxKind.ExportKeyword) ?? false;
        if (!funcName || !exportable) continue;

        let isTool = false;
        let isProtected = false;
        let description: string | undefined = undefined;
        const paramDescMap = new Map<string, string>();

        for (const node of funcDecl.getChildren(source)) {
            if (node.kind != ts.SyntaxKind.JSDoc) continue;

            const jsdoc = node as ts.JSDoc;
            description = jsdoc.comment ? `${jsdoc.comment}` : undefined;
            description = description?.replace(/[\r\n]/g, " ");

            for (const tag of jsdoc.tags ?? []) {
                if (tag.tagName.text == "toolbelt") {
                    isTool = true;
                }

                if (tag.tagName.text == "protected") {
                    isProtected = true;
                }

                if (tag.kind == ts.SyntaxKind.JSDocParameterTag) {
                    const paramTag = tag as ts.JSDocParameterTag;
                    if (!paramTag.comment) continue;

                    const param = (paramTag.name as ts.Identifier).text;
                    const desc = `${paramTag.comment}`.replace(/[\r\n]/g, " ");
                    paramDescMap.set(param, desc);
                }
            }
        }

        if (!isTool) continue;

        const name = `${namespace}:${funcName}`;
        const parameters: Tool["parameters"] = { type: "object", properties: {}, required: [] };
        const paramOrdering: string[] = [];

        for (const param of funcDecl.parameters) {
            const paramName = (param.name as ts.Identifier).text;
            // deno-lint-ignore no-explicit-any
            const paramSchema: any = param.type ? typeNodeToSchema(param.type) : {};
            const paramDesc = paramDescMap.get(paramName);
            if (paramDesc) paramSchema.description = paramDesc;
            parameters.properties![paramName] = paramSchema;
            if (!param.questionToken) parameters.required!.push(paramName);
            paramOrdering.push(paramName);
        }

        tools.push({
            name,
            description,
            parameters,
            protected: isProtected,
            callback: async (params) => {
                try {
                    const result = await module[funcName](...paramOrdering.map((name) => params[name]));
                    return { type: "success", result };
                } catch (e) {
                    const message = e instanceof Error ? e.message : `${e}`;
                    return { type: "failed", message };
                }
            },
        });
    }

    return tools;
}

if (import.meta.main) {
    const {
        _,
        config: configFile = "toolbelt.json",
        model = "gemma4:e2b",
        nothink = false,
    } = parseArgs(Deno.args, {
        string: ["config", "model"],
        boolean: ["nothink"],
        alias: {
            config: ["C"],
            model: ["M"],
        },
    });

    const config: Config = JSON.parse(await Deno.readTextFile(configFile));
    const tools: Tool[] = [];
    const encoder = new TextEncoder();
    const approvedTools = new Set<string>();
    let messages: Message[] = [];

    console.log("Welcome to Toolbelt!\n");

    for (const toolScript of config.tools) {
        const loaded = await loadToolsFrom(resolve(configFile, "..", toolScript));
        tools.push(...loaded);
    }

    console.log(
        `%cDiscovered %c${tools.length} %ctools`,
        "color: gray",
        "color: white; font-weight: bold",
        "color: gray",
    );

    for (const tool of tools) {
        if (tool.protected) {
            console.log(
                `  %cTool: %c${tool.name} %cPROTECTED %c(${tool.description ?? "no description"})`,
                "color: gray",
                "color: yellow",
                "color: blue; font-weight: bold",
                "color: gray; font-style: italic",
            );
        } else {
            console.log(
                `  %cTool: %c${tool.name} %c(${tool.description ?? "no description"})`,
                "color: gray",
                "color: yellow",
                "color: gray; font-style: italic",
            );
        }
    }

    console.log(
        "\n%cReady. Type %c/? %cfor help.\n",
        "color: white",
        "color: yellow; font-weight: bold",
        "color: white",
    );

    while (true) {
        const userMessage = prompt("\x1b[97m>\x1b[0m");
        if (!userMessage) continue;

        if (userMessage.startsWith("/")) {
            switch (userMessage.split(" ", 2)[0]) {
                case "/?":
                case "/help":
                    [
                        ["/? | /help", "Show help"],
                        ["/bye | /quit", "Quit Toolbelt"],
                        ["/clear", "Clear chat context"],
                    ].forEach(([cmd, desc]) =>
                        console.log(
                            `%c${cmd.padEnd(24)}%c${desc}`,
                            "color: white; font-weight: bold",
                            "color: gray",
                        )
                    );
                    continue;
                case "/bye":
                case "/quit":
                    Deno.exit(0);
                    break;
                case "/log":
                    console.log(messages);
                    continue;
                case "/clear":
                    messages = [];
                    continue;
                default:
                    console.log(`%cUnknown command: ${userMessage}`, "color: red");
                    continue;
            }
        } else {
            messages.push({ role: "user", content: userMessage });
        }

        while (true) {
            const stream = await ollama.chat({
                model,
                messages,
                tools: tools.map(({ name, description, parameters }) => ({
                    type: "function",
                    function: { name, description, parameters },
                })),
                stream: true,
                think: !nothink,
            });

            let thinking = "";
            let content = "";
            const toolCalls: ToolCall[] = [];
            let doneThinking = false;

            for await (const chunk of stream) {
                if (chunk.message.thinking) {
                    thinking += chunk.message.thinking;
                    Deno.stdout.write(encoder.encode(`\x1b[90m${chunk.message.thinking}\x1b[0m`));
                }

                if (chunk.message.content) {
                    if (!doneThinking) {
                        doneThinking = true;
                        console.log();
                    }
                    content += chunk.message.content;
                    Deno.stdout.write(encoder.encode(`\x1b[93m${chunk.message.content}\x1b[0m`));
                }

                if (chunk.message.tool_calls?.length) {
                    toolCalls.push(...chunk.message.tool_calls);
                }
            }

            if (thinking || content || toolCalls.length) {
                messages.push({ role: "assistant", thinking, content, tool_calls: toolCalls });
            }

            if (!toolCalls.length) {
                break;
            } else {
                console.log();
            }

            for (const call of toolCalls) {
                const tool = tools.find((tool) => tool.name == call.function.name);

                if (tool) {
                    if (tool.protected && !approvedTools.has(tool.name)) {
                        console.log(
                            `%c[!] %c${model} want to use %c${tool.name}\n`,
                            "color: yellow; font-weight: bold",
                            "color: yellow",
                            "color: yellow; font-weight: bold",
                        );
                        console.log(
                            `  %c${tool.name} is a %cprotected %ctool`,
                            "color: yellow",
                            "color: yellow; font-weight: bold",
                            "color: yellow",
                        );
                        console.log(
                            `  %c${model} want to use the tool with`,
                            "color: yellow",
                            call.function.arguments,
                        );
                        console.log("\n%cDo you want to continue?\n", "color: yellow");
                        [
                            "  %c[Y] %cto approve just this time",
                            "  %c[A] %cto approve for entire session",
                            "  %c[N] %cto reject",
                        ].forEach((m) => console.log(m, "color: blue; font-weight: bold", "color: white"));

                        switch (prompt("Your choice?", "Y")!) {
                            case "Y":
                            case "y":
                                break;
                            case "A":
                            case "a":
                                console.log(
                                    `%c${tool.name} %cis now approved for this session`,
                                    "color: blue; font-weight: bold",
                                    "color: blue",
                                );
                                approvedTools.add(tool.name);
                                break;
                            case "N":
                            case "n":
                                console.log(
                                    `%c[Tool call: %c${tool.name}%c] REJECTED`,
                                    "color: red",
                                    "color: red; font-weight: bold",
                                    "color: red",
                                );
                                messages.push({
                                    role: "tool",
                                    tool_name: call.function.name,
                                    content: "Tool call denied by user",
                                });
                                continue;
                        }
                    }

                    console.log(
                        `%c[Tool call: %c${tool.name}%c]`,
                        "color: blue",
                        "color: blue; font-weight: bold",
                        "color: blue",
                    );

                    const result = await tool.callback(call.function.arguments);
                    messages.push({ role: "tool", tool_name: call.function.name, content: JSON.stringify(result) });
                } else {
                    messages.push({ role: "tool", tool_name: call.function.name, content: "Unknown tool" });
                }
            }
        }

        console.log();
    }
}
