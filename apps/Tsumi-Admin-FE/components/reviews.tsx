"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Star } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { PersonLink } from "@/components/person-link";
import { Button } from "@/components/ui/button";
import { useCan } from "@/lib/access";
import { api, ApiError } from "@/lib/api";
import { formatDateTime, fullName, timeAgo } from "@/lib/format";
import type { Review } from "@/lib/types";
import { cn } from "@/lib/utils";

/** What a customer said about a runner, and taking it out when it is abusive or fake. */
export function ReviewItem({ review, showErrand = true }: { review: Review; showErrand?: boolean }) {
  const can = useCan();
  const client = useQueryClient();
  const runner = fullName(review.runner);

  async function act(name: "remove" | "restore", body: object, done: string) {
    await api(`/admin/reviews/${review.id}/${name}/`, { method: "POST", body });
    toast.success(done);
    client.invalidateQueries();
  }

  return (
    <div className="space-y-1 text-sm">
      <div className="flex min-h-8 items-center justify-between gap-4">
        <div role="img" aria-label={`${review.stars} of 5 stars`} className="flex gap-0.5">
          {[1, 2, 3, 4, 5].map((n) => (
            <Star key={n} className={cn("h-4 w-4", n <= review.stars ? "fill-foreground" : "text-muted-foreground/50")} />
          ))}
        </div>
        {can("users", "manage") &&
          (review.removed_at ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                act("restore", {}, `It counts in ${runner}'s rating again.`).catch((err) =>
                  toast.error(err instanceof ApiError ? err.message : "Could not put it back. Try again.")
                )
              }
            >
              Put it back
            </Button>
          ) : (
            <ConfirmDialog
              trigger={
                <Button size="sm" variant="outline">
                  Remove
                </Button>
              }
              title="Remove this review?"
              description={`It stops counting in ${runner}'s rating. You can put it back later. A bad review that is fair should stay.`}
              confirmLabel="Remove"
              confirmVariant="destructive"
              field={{ label: "Why? (only staff see this)", placeholder: "Insults the runner", required: true, multiline: true }}
              onConfirm={(reason) => act("remove", { reason }, "Removed. It no longer counts.")}
            />
          ))}
      </div>
      {review.comment && <p className="whitespace-pre-wrap break-words text-base">{review.comment}</p>}
      <p className="text-muted-foreground">
        <PersonLink user={review.customer} /> about <PersonLink user={review.runner} />,{" "}
        <time dateTime={review.created_at} title={formatDateTime(review.created_at)}>
          {timeAgo(review.created_at)}
        </time>
        .{" "}
        {showErrand && can("errands") && (
          <Link href={`/errands/${review.errand}`} className="underline">
            {review.errand_title}
          </Link>
        )}
      </p>
      {review.removed_at && <p>Removed {formatDateTime(review.removed_at)}. It doesn&apos;t count in the rating.</p>}
    </div>
  );
}
