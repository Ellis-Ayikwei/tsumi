"use client";

import { DeleteAccountScreen } from "@tsumi/ui/components/delete-account-screen";

import { client } from "@/lib/client";

export default function Page() {
  return (
    <DeleteAccountScreen
      client={client}
      userType="customer"
      errandHref="/errands"
      wrongTypeMessage="This is the customer app. Runners use the Tsumi Runner app."
    />
  );
}
