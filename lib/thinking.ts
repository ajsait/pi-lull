// pi-lull - thinking presentation adapter.
//
// Based on Pi Calm by Kun Chen, itself adapted from the Firstmate project.
// Copyright (c) 2026 Kun Chen and Alvi Sait. MIT License - see LICENSE.
//
// Verified against Pi 1.10.0. While Lull is on (and `/lull thinking` has not
// asked to show it), thinking blocks are filtered out
// of the message handed to Pi's stock AssistantMessageComponent renderer, so
// thinking occupies zero rows whatever the hideThinkingBlock setting is. The
// unfiltered message is kept on lastMessage, so turning Lull off restores the
// reasoning byte-for-byte. The message object itself is never mutated: session
// data and model context are untouched.
import * as PiCodingAgent from "@earendil-works/pi-coding-agent";
import type { AssistantMessageComponent as PiAssistantMessageComponent } from "@earendil-works/pi-coding-agent";
import { wrapMethod } from "./patch.ts";
import { lullHidesThinking } from "./visibility.ts";

type AssistantMessage = Parameters<PiAssistantMessageComponent["updateContent"]>[0];
type UpdateContent = (this: PiAssistantMessageComponent, message: AssistantMessage, ...rest: unknown[]) => void;

export function installLullThinkingLayout(): void {
  const proto = PiCodingAgent.AssistantMessageComponent?.prototype;
  if (!proto) throw new Error("pi-lull requires AssistantMessageComponent");
  wrapMethod<UpdateContent>(proto, "updateContent", (original) =>
    function (this: PiAssistantMessageComponent, message: AssistantMessage, ...rest: unknown[]): void {
      const shown = lullHidesThinking()
        ? { ...message, content: message.content.filter((block) => block.type !== "thinking") }
        : message;
      original.call(this, shown, ...rest);
      if (shown !== message) (this as unknown as { lastMessage?: AssistantMessage }).lastMessage = message;
    },
  );
}
