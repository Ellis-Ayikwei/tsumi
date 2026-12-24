import { createApiClient } from "@tsumi/ui/lib/api";

export const client = createApiClient({
  baseUrl: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000",
  storagePrefix: "tsumi_customer",
});

export const { api } = client;

export const realtimeUrl = process.env.NEXT_PUBLIC_REALTIME_URL ?? "ws://localhost:8001";
