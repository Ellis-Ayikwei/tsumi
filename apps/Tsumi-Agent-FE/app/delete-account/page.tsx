"use client";

import { DeleteAccountScreen } from "@tsumi/ui/components/delete-account-screen";

import { client } from "@/lib/client";

export default function Page() {
  return (
    <DeleteAccountScreen
      client={client}
      userType="agent"
      errandHref="/jobs"
      wrongTypeMessage="This is the Tsumi Runner app. Customers use the Tsumi app to post errands."
    />
  );
}
