"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";

import { ApiError, type ApiClient } from "../lib/api";
import type { SessionUser, UserType } from "../lib/types";
import { Button } from "./button";
import { RunnerLoader } from "./runner-loader";
import { ErrorState } from "./states";

const SessionContext = createContext<SessionUser | null>(null);

/** Sign-in page that leads back to where the person is now. */
function signInPath(): string {
  const here = window.location.pathname + window.location.search;
  return here === "/" ? "/login" : `/login?next=${encodeURIComponent(here)}`;
}

/** The signed-in user. Only valid inside <SessionGate>. */
export function useSession(): SessionUser {
  const user = useContext(SessionContext);
  if (!user) throw new Error("useSession must be used inside <SessionGate>");
  return user;
}

/**
 * Renders children only for a signed-in user of `requiredType`. The stored
 * token is not trusted on its own: the user is re-fetched from the API.
 */
export function SessionGate({
  client,
  requiredType,
  wrongTypeMessage,
  children,
}: {
  client: ApiClient;
  requiredType: UserType;
  wrongTypeMessage: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [hasToken, setHasToken] = useState<boolean | null>(null);

  useEffect(() => {
    const present = Boolean(client.tokens.access());
    setHasToken(present);
    if (!present) router.replace(signInPath());
  }, [client, router]);

  const me = useQuery({
    queryKey: ["me"],
    queryFn: () => client.api<SessionUser>("/auth/user/"),
    enabled: hasToken === true,
    retry: false,
  });

  // Only a rejected session goes to login; offline and server errors can be retried here.
  const rejected = me.error instanceof ApiError && me.error.status === 401;
  useEffect(() => {
    if (rejected) router.replace(signInPath());
  }, [rejected, router]);

  if (!me.data && me.isError && !rejected) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6">
        <ErrorState error={me.error} onRetry={() => me.refetch()} />
      </div>
    );
  }

  if (!me.data) {
    return (
      <div role="status" className="flex min-h-dvh items-center justify-center">
        <RunnerLoader className="h-24" />
        <span className="sr-only">Loading</span>
      </div>
    );
  }

  if (me.data.user_type !== requiredType) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-lg font-semibold">Wrong app for this account</p>
        <p className="text-sm text-muted-foreground">{wrongTypeMessage}</p>
        <Button
          variant="outline"
          className="rounded-full"
          onClick={async () => {
            await client.logout();
            router.replace("/login");
          }}
        >
          Sign out
        </Button>
      </div>
    );
  }

  return <SessionContext.Provider value={me.data}>{children}</SessionContext.Provider>;
}
