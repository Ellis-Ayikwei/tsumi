"use client";

import { useQuery } from "@tanstack/react-query";
import { MessageSquare, Phone } from "lucide-react";
import { use } from "react";
import { ENTRY_LABELS } from "@tsumi/ui/lib/types";

import { StaffNotes } from "@/components/activity";
import { MessageDialog } from "@/components/message-dialog";
import { PageHeader } from "@/components/page-header";
import { PersonLink } from "@/components/person-link";
import { ReviewItem } from "@/components/reviews";
import { ErrorState, LoadingRows } from "@/components/states";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCan } from "@/lib/access";
import { api } from "@/lib/api";
import { canStillChange, ERRAND_TYPES, whatIsHappening } from "@/lib/errands";
import { formatDateTime, fullName, humanize, isErased } from "@/lib/format";
import { formatGhs } from "@/lib/money";
import type { AdminErrandDetail, UserRef } from "@/lib/types";

import { ErrandActions } from "./actions";
import { ChatCard, DisputePanel } from "./dispute";
import { EditErrandDialog } from "./edit";

function Person({ role, user, errand }: { role: string; user: UserRef; errand: AdminErrandDetail }) {
  const can = useCan();
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <div className="text-muted-foreground">{role}</div>
        <PersonLink user={user} className="font-medium" />
        {!isErased(user) && <div className="truncate text-muted-foreground">{user.phone_number ?? user.email}</div>}
      </div>
      {can("users", "manage") && !isErased(user) && (
        <MessageDialog
          user={user}
          errand={errand}
          trigger={
            <Button variant="outline" className="h-11 w-11 shrink-0 p-0" aria-label={`Write to ${fullName(user)}`}>
              <MessageSquare />
            </Button>
          }
        />
      )}
      {user.phone_number && (
        <Button asChild variant="outline" className="h-11 w-11 shrink-0 p-0">
          <a href={`tel:${user.phone_number}`} aria-label={`Call ${fullName(user)}`}>
            <Phone />
          </a>
        </Button>
      )}
    </div>
  );
}

export default function ErrandDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const can = useCan();
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ["errand", id],
    queryFn: () => api<AdminErrandDetail>(`/admin/errands/${id}/`),
  });

  if (isLoading) return <LoadingRows />;
  if (error || !data)
    return (
      <>
        <PageHeader title="Errand" />
        <ErrorState error={error} onRetry={() => refetch()} />
      </>
    );

  return (
    <>
      <PageHeader
        title={data.title}
        description={`${ERRAND_TYPES[data.errand_type]}, posted ${formatDateTime(data.created_at)}`}
        actions={
          <>
            <StatusBadge status={data.status} />
            {can("errands", "manage") && canStillChange(data) && <EditErrandDialog errand={data} />}
          </>
        }
      />
      {/* One column on a phone, where whom to call comes before what already happened. */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
        <div className="contents lg:col-span-2 lg:grid lg:gap-4">
          <Card>
            <CardContent className="space-y-4 p-6">
              <p>{whatIsHappening(data)}</p>
              <ErrandActions errand={data} />
            </CardContent>
          </Card>
          <DisputePanel errand={data} />
          <ChatCard errand={data} />
          {data.review && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Review</CardTitle>
              </CardHeader>
              <CardContent>
                <ReviewItem review={data.review} showErrand={false} />
              </CardContent>
            </Card>
          )}
          <Card className="max-lg:order-1">
            <CardHeader>
              <CardTitle className="text-base">Timeline</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-4 text-sm">
                {data.events.map((event, i) => (
                  <li key={i} className="flex flex-col gap-1 sm:flex-row sm:gap-4">
                    <time dateTime={event.created_at} className="w-36 shrink-0 text-muted-foreground">
                      {formatDateTime(event.created_at)}
                    </time>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <StatusBadge status={event.to_status} />
                        <span className="break-all text-muted-foreground">{event.actor_email ?? "Tsumi"}</span>
                      </div>
                      {event.note && <p className="break-words">{event.note}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
          <div className="max-lg:order-1">
            <StaffNotes about="errand" id={id} />
          </div>
        </div>

        <div className="contents lg:grid lg:gap-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">People</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <Person role="Customer" user={data.customer} errand={data} />
              {data.agent ? (
                <Person role="Runner" user={data.agent} errand={data} />
              ) : (
                <div>
                  <div className="text-muted-foreground">Runner</div>
                  Nobody yet
                </div>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Money</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span>Customer pays</span>
                <span className="font-medium tabular-nums">{formatGhs(data.price_pesewas)}</span>
              </div>
              <div className="flex justify-between">
                <span>Runner gets</span>
                <span className="tabular-nums">{formatGhs(data.agent_payout_pesewas)}</span>
              </div>
              <div className="flex justify-between">
                <span>Tsumi&apos;s fee ({data.commission_bps / 100}%)</span>
                <span className="tabular-nums">{formatGhs(data.commission_pesewas)}</span>
              </div>
              {data.escrow && (
                <div className="flex items-center justify-between border-t pt-3">
                  <span>TsumiSafe</span>
                  <StatusBadge status={data.escrow.status} />
                </div>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Route</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {data.stops.length > 0 ? (
                <ol className="space-y-3">
                  {data.stops.map((stop) => (
                    <li key={stop.position}>
                      <div className="text-muted-foreground">
                        {stop.position + 1}. {stop.kind === "pickup" ? "Pickup" : "Drop-off"}
                      </div>
                      {stop.lat && stop.lng ? (
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${stop.lat},${stop.lng}`}
                          target="_blank"
                          rel="noreferrer"
                          className="underline"
                        >
                          {stop.address || `${stop.lat}, ${stop.lng}`}
                        </a>
                      ) : (
                        stop.address
                      )}
                      {stop.note && <div className="text-muted-foreground">{stop.note}</div>}
                    </li>
                  ))}
                </ol>
              ) : isErased(data.customer) ? (
                <p className="text-muted-foreground">The addresses were erased with the customer&apos;s account.</p>
              ) : (
                <>
                  {data.pickup_address && (
                    <div>
                      <div className="text-muted-foreground">Pickup</div>
                      {data.pickup_address}
                    </div>
                  )}
                  <div>
                    <div className="text-muted-foreground">Drop-off</div>
                    {data.dropoff_address || "-"}
                  </div>
                </>
              )}
              {data.scheduled_for && (
                <div>
                  <div className="text-muted-foreground">Wanted</div>
                  {formatDateTime(data.scheduled_for)}
                </div>
              )}
              {data.description && (
                <div>
                  <div className="text-muted-foreground">Notes</div>
                  <p className="whitespace-pre-wrap break-words">{data.description}</p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-base">Ledger lines</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>What</TableHead>
                <TableHead className="hidden sm:table-cell">Wallet</TableHead>
                <TableHead className="hidden md:table-cell">By</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.ledger.map((line) => (
                <TableRow key={line.id}>
                  <TableCell>{formatDateTime(line.created_at)}</TableCell>
                  <TableCell>
                    {ENTRY_LABELS[line.entry_type]}
                    <div className="break-all text-xs text-muted-foreground sm:hidden">
                      {line.wallet_owner_email ?? humanize(line.wallet_kind)}
                    </div>
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">{line.wallet_owner_email ?? humanize(line.wallet_kind)}</TableCell>
                  <TableCell className="hidden md:table-cell">{line.actor_email ?? "Tsumi"}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">{formatGhs(line.amount_pesewas)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}
