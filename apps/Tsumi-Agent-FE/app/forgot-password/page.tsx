"use client";

import { ForgotPasswordScreen } from "@tsumi/ui/components/password-reset";

import { client } from "@/lib/client";

export default function Page() {
  return <ForgotPasswordScreen client={client} time="night" />;
}
