import Link from "next/link";

import { Button } from "./button";
import { MessageCircle } from "./icons";

/** Opens an errand's chat. Shows how many messages are waiting in it. */
export function ChatLink({ href, name, unread }: { href: string; name: string; unread: number }) {
  return (
    <Button asChild variant="outline" size="iconLg" className="relative shrink-0 [&_svg]:size-5">
      <Link href={href} aria-label={unread ? `Chat with ${name}, ${unread} new` : `Chat with ${name}`}>
        <MessageCircle />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-destructive px-1 text-center text-xs font-semibold leading-5 text-destructive-foreground">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </Link>
    </Button>
  );
}

/** The same count on an errand's card, in words. Nothing when there is nothing new. */
export function NewMessages({ count }: { count: number }) {
  if (!count) return null;
  return (
    <p className="flex items-center gap-1.5 text-xs font-semibold">
      <MessageCircle className="h-3.5 w-3.5 text-brand" aria-hidden />
      {count === 1 ? "1 new message" : `${count} new messages`}
    </p>
  );
}
