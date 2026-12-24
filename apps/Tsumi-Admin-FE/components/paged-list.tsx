"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { Pager } from "@/components/pager";
import { ErrorState, LoadingRows } from "@/components/states";
import { api, qs } from "@/lib/api";
import type { Page } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * One page of a list from the API, and what to show while it loads, when it fails and when
 * nothing matches. Changing `params` keeps the old rows, dimmed, until the new ones are here.
 */
export function PagedList<T>({
  name,
  path,
  params,
  version,
  onPage,
  empty,
  children,
}: {
  /** Starts the query key, so invalidating it reloads every list of this kind. */
  name: string;
  path: string;
  params: Record<string, string>;
  /** Another value reloads the list. */
  version?: number;
  /** Left out where the first few rows are enough. */
  onPage?: (page: string) => void;
  empty: React.ReactNode;
  children: (rows: T[]) => React.ReactNode;
}) {
  const { data, error, isLoading, isPlaceholderData, refetch } = useQuery({
    queryKey: [name, path, params, version],
    queryFn: () => api<Page<T>>(`${path}${qs(params)}`),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      {isLoading && <LoadingRows />}
      {error && <ErrorState error={error} onRetry={() => refetch()} />}
      {data && (
        <div aria-busy={isPlaceholderData} className={cn("transition-opacity", isPlaceholderData && "opacity-50")}>
          {data.results.length > 0 ? children(data.results) : empty}
          {onPage && <Pager page={Number(params.page || 1)} data={data} onPage={(page) => onPage(String(page))} />}
        </div>
      )}
    </>
  );
}
