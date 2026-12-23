import type { InfiniteData, QueryClient } from "@tanstack/react-query";

import type { ChatMessage, ChatPage } from "./types";

type Chat = InfiniteData<ChatPage, string>;

/** Adds a message to its chat on this device, or replaces it if it is already there. */
export function saveMessage(queryClient: QueryClient, message: ChatMessage) {
  const queryKey = ["messages", message.errand];
  queryClient.setQueryData<Chat>(queryKey, (chat) => {
    if (!chat) return chat;
    const known = chat.pages.some((page) => page.results.some((m) => m.id === message.id));
    const pages = chat.pages.map((page, i) => ({
      ...page,
      results: known
        ? page.results.map((m) => (m.id === message.id ? message : m))
        : i > 0
          ? page.results
          : [message, ...page.results].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)),
    }));
    return { ...chat, pages };
  });
  if (queryClient.isFetching({ queryKey })) {
    // The answer on its way may have been written before this message, so ask again.
    void queryClient.cancelQueries({ queryKey }).then(() => queryClient.invalidateQueries({ queryKey }));
  }
}

/** `reader` has seen everything sent to them in this chat. */
export function saveRead(queryClient: QueryClient, errandId: string, reader: string) {
  const readAt = new Date().toISOString();
  queryClient.setQueryData<Chat>(["messages", errandId], (chat) =>
    chat && {
      ...chat,
      pages: chat.pages.map((page) => ({
        ...page,
        results: page.results.map((m) => (m.sender.id === reader || m.read_at ? m : { ...m, read_at: readAt })),
      })),
    }
  );
}
