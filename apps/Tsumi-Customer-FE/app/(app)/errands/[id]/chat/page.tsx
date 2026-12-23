import type { Viewport } from "next";

import { ChatView } from "@tsumi/ui/components/chat-view";

// Android shrinks the page above the keyboard, so the text box stays in sight.
export const viewport: Viewport = { interactiveWidget: "resizes-content" };

export default async function ChatPage({ params }: { params: Promise<{ id: string }> }) {
  return <ChatView errandId={(await params).id} />;
}
