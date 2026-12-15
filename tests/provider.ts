// pi-lull test fixture: deterministic scripted model, custom tools and an
// approval prompt. Loaded only by tests/lull_test.py, never by Pi itself
// (Pi loads only index.ts from an extension directory). No network.
//
// Pattern adapted from Pi Calm's test fixtures by Kun Chen.
// Copyright (c) 2026 Kun Chen and Alvi Sait. MIT License - see LICENSE.
import { appendFileSync } from "node:fs";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

const mark = (e: string) => process.env.LULL_MARKERS && appendFileSync(process.env.LULL_MARKERS, `${Date.now()} ${e}\n`);

type Block = { type: "thinking"; thinking: string } | { type: "text"; text: string } | { type: "toolCall"; name: string; arguments: Record<string, unknown> };

// One script step per assistant turn, chosen by how many assistant messages exist.
const SCRIPT: Block[][] = [
  [
    { type: "thinking", thinking: "SECRET_THINKING_ALPHA I should run a command." },
    { type: "text", text: "VISIBLE_ASSISTANT_ONE Let me look around." },
    { type: "toolCall", name: "bash", arguments: { command: "echo RAW_BASH_OUTPUT_LINE; printf 'l%s\\n' 1 2 3 4 5 6 7 8 9 10 11 12" } },
  ],
  [
    { type: "thinking", thinking: "SECRET_THINKING_BETA Now parallel work." },
    { type: "toolCall", name: "read", arguments: { path: "notes.txt" } },
    { type: "toolCall", name: "bash", arguments: { command: "sleep 4; echo RAW_SLEEP_DONE" } },
    { type: "toolCall", name: "bash", arguments: { command: "echo RAW_FAIL_STDOUT; echo FAIL_REASON_VISIBLE >&2; exit 3" } },
    // Edits its own file: a parallel read of the same file would race (#2).
    { type: "toolCall", name: "edit", arguments: { path: "draft.txt", edits: [{ oldText: "SECRET_FILE_CONTENT", newText: "EDITED_CONTENT" }] } },
    { type: "toolCall", name: "slow_custom", arguments: { seconds: 3, payload: "RAW_CUSTOM_ARG" } },
  ],
  [
    { type: "toolCall", name: "write", arguments: { path: "out.txt", content: "RAW_WRITE_CONTENT\nmore" } },
    { type: "toolCall", name: "guarded", arguments: { payload: "RAW_GUARDED_ARG" } },
  ],
  [{ type: "text", text: "VISIBLE_FINAL_ANSWER all done." }],
];

// LULL_SCRIPT=parallel: three quick tools finish while a fourth still runs.
const PARALLEL: Block[][] = [
  [
    // Only Pi's default tools (read, bash, edit, write) are active.
    { type: "toolCall", name: "read", arguments: { path: "notes.txt" } },
    { type: "toolCall", name: "bash", arguments: { command: "echo RAW_QUICK" } },
    { type: "toolCall", name: "read", arguments: { path: "notes.txt" } },
    { type: "toolCall", name: "bash", arguments: { command: "sleep 3; echo RAW_PARALLEL_DONE" } },
  ],
  [{ type: "text", text: "VISIBLE_FINAL_ANSWER parallel done." }],
];
const ACTIVE = process.env.LULL_SCRIPT === "parallel" ? PARALLEL : SCRIPT;

export default function (pi: ExtensionAPI): void {
  pi.registerTool({
    name: "slow_custom",
    label: "Slow custom",
    description: "Sleeps",
    parameters: Type.Object({ seconds: Type.Number(), payload: Type.String() }),
    async execute(_id, params, signal, onUpdate) {
      for (let i = 0; i < params.seconds; i++) {
        onUpdate?.({ content: [{ type: "text", text: `RAW_CUSTOM_PROGRESS ${i}` }], details: undefined });
        await new Promise((r) => setTimeout(r, 1000));
        if (signal?.aborted) break;
      }
      return { content: [{ type: "text", text: "RAW_CUSTOM_RESULT" }], details: undefined };
    },
  });
  pi.registerTool({
    name: "guarded",
    label: "Guarded",
    description: "Needs approval",
    parameters: Type.Object({ payload: Type.String() }),
    async execute() {
      return { content: [{ type: "text", text: "RAW_GUARDED_RESULT" }], details: undefined };
    },
  });
  // Approval request, as a permission extension would raise it.
  pi.on("tool_call", async (event, ctx) => {
    if (event.toolName !== "guarded") return;
    mark("approval-asked");
    const ok = await ctx.ui.confirm("APPROVAL_REQUEST_VISIBLE", "Allow guarded tool?");
    mark(`approval-${ok}`);
    if (!ok) return { block: true, reason: "BLOCKED_BY_USER_VISIBLE" };
  });

  pi.registerProvider("lull-test", {
    baseUrl: "http://127.0.0.1/unused", apiKey: "test-only", api: "openai-completions",
    models: [{ id: "scripted", name: "Lull scripted", reasoning: true, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 100000, maxTokens: 1000 }],
    streamSimple(model, context) {
      const turns = context.messages.filter((m) => m.role === "assistant").length;
      const step = ACTIVE[turns % ACTIVE.length];
      mark(`turn ${turns}`);
      const stream = createAssistantMessageEventStream();
      const output: any = { role: "assistant", content: [], api: model.api, provider: model.provider, model: model.id, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: Date.now() };
      (async () => {
        stream.push({ type: "start", partial: output });
        let n = 0;
        for (const b of step) {
          await new Promise((r) => setTimeout(r, 300));
          const i = output.content.length;
          if (b.type === "thinking") {
            output.content.push({ type: "thinking", thinking: "" });
            stream.push({ type: "thinking_start", contentIndex: i, partial: output });
            output.content[i].thinking = b.thinking;
            stream.push({ type: "thinking_delta", contentIndex: i, delta: b.thinking, partial: output });
            stream.push({ type: "thinking_end", contentIndex: i, content: b.thinking, partial: output });
          } else if (b.type === "text") {
            output.content.push({ type: "text", text: "" });
            stream.push({ type: "text_start", contentIndex: i, partial: output });
            output.content[i].text = b.text;
            stream.push({ type: "text_delta", contentIndex: i, delta: b.text, partial: output });
            stream.push({ type: "text_end", contentIndex: i, content: b.text, partial: output });
          } else {
            const call = { type: "toolCall", id: `call_${turns}_${n++}`, name: b.name, arguments: b.arguments };
            output.content.push(call);
            stream.push({ type: "toolcall_start", contentIndex: i, partial: output });
            stream.push({ type: "toolcall_delta", contentIndex: i, delta: JSON.stringify(b.arguments), partial: output });
            stream.push({ type: "toolcall_end", contentIndex: i, toolCall: call as any, partial: output });
          }
        }
        output.stopReason = output.content.some((c: any) => c.type === "toolCall") ? "toolUse" : "stop";
        stream.push({ type: "done", reason: output.stopReason, message: output });
        stream.end();
        mark(`turn-done ${turns}`);
      })();
      return stream;
    },
  });

  pi.registerCommand("go", {
    description: "Run the scripted conversation",
    handler: async (_a, ctx) => {
      const model = ctx.modelRegistry.find("lull-test", "scripted");
      if (!model || !(await pi.setModel(model))) throw new Error("model unavailable");
      pi.sendUserMessage("VISIBLE_USER_PROMPT please work");
    },
  });
}
