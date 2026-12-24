"use client";

import { DownloadButton, Filters, OnlyUser, SearchBox } from "@/components/filters";
import { PageHeader } from "@/components/page-header";
import { PagedList } from "@/components/paged-list";
import { ReviewItem } from "@/components/reviews";
import { EmptyState } from "@/components/states";
import { NativeSelect } from "@/components/ui/native-select";
import { useFilters } from "@/lib/filters";
import type { Review } from "@/lib/types";

export default function ReviewsPage() {
  const { get, set } = useFilters();
  const removed = get("removed");
  const params = { stars: get("stars"), removed, q: get("q"), user: get("user"), page: get("page") };

  return (
    <>
      <PageHeader
        title="Reviews"
        description="What customers say about runners. Remove one only when it is abusive or fake."
        actions={<DownloadButton path="/admin/reviews/" params={params} name="reviews" />}
      />
      <Filters>
        <SearchBox label="Search reviews" placeholder="Words, name or phone" value={params.q} onSearch={(q) => set({ q })} />
        <NativeSelect aria-label="Stars" value={params.stars} onChange={(e) => set({ stars: e.target.value })}>
          <option value="">Any stars</option>
          <option value="1,2">1 or 2 stars</option>
          <option value="3">3 stars</option>
          <option value="4,5">4 or 5 stars</option>
        </NativeSelect>
        <NativeSelect aria-label="State" value={removed} onChange={(e) => set({ removed: e.target.value })}>
          <option value="">Counted</option>
          <option value="1">Removed</option>
        </NativeSelect>
        <OnlyUser id={params.user} onClear={() => set({ user: "" })} />
      </Filters>
      <PagedList<Review>
        name="reviews"
        path="/admin/reviews/"
        params={params}
        onPage={(page) => set({ page })}
        empty={<EmptyState title={removed ? "No review was removed" : "No reviews match"} />}
      >
        {(reviews) => (
          <ul className="divide-y rounded-xl border bg-card">
            {reviews.map((review) => (
              <li key={review.id} className="p-4">
                <ReviewItem review={review} />
              </li>
            ))}
          </ul>
        )}
      </PagedList>
    </>
  );
}
