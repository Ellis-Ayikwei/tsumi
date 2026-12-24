"use client";

import { ResetPasswordScreen } from "@tsumi/ui/components/password-reset";

import { client } from "@/lib/client";

export default function Page() {
  return <ResetPasswordScreen client={client} time="night" />;
}
