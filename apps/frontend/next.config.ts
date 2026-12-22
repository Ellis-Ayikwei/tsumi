import type { NextConfig } from "next";

// A production build without these URLs leaves them empty: nothing redirects and
// links stay on this site, because localhost means the visitor's own machine.
const isProduction = process.env.NODE_ENV === "production";
const customerApp = (
  process.env.NEXT_PUBLIC_CUSTOMER_APP_URL || (isProduction ? "" : "http://localhost:3003")
).replace(/\/$/, "");
const agentApp = (
  process.env.NEXT_PUBLIC_AGENT_APP_URL || (isProduction ? "" : "http://localhost:3004")
).replace(/\/$/, "");

// Posting, sign-in and the signed-in screens live in the Customer and Agent apps.
// Specific routes come before catch-alls. Catch-alls use the unnamed (.*) form so
// Next does not append the matched path to the destination as a query string.
const appRedirects = [
  ["/request-errand", customerApp, "/"],
  ["/auth/login", customerApp, "/login"],
  ["/auth/signup", customerApp, "/signup"],
  ["/dashboard", customerApp, "/"],
  ["/errands", customerApp, "/errands"],
  ["/errands/:id", customerApp, "/errands/:id"],
  ["/wallet/topup", customerApp, "/wallet/topup"],
  ["/wallet", customerApp, "/wallet"],
  ["/wallet/(.*)", customerApp, "/wallet"],
  ["/history", customerApp, "/errands"],
  ["/notifications", customerApp, "/notifications"],
  ["/notifications/(.*)", customerApp, "/notifications"],
  ["/profile", customerApp, "/profile"],
  ["/settings", customerApp, "/profile"],
  ["/settings/(.*)", customerApp, "/profile"],
  ["/reviews", customerApp, "/errands"],
  ["/reviews/(.*)", customerApp, "/errands"],
  ["/agent/earnings", agentApp, "/earnings"],
  ["/agent/profile", agentApp, "/profile"],
  ["/agent/settings", agentApp, "/profile"],
  ["/agent", agentApp, "/"],
  ["/agent/(.*)", agentApp, "/"],
] as const;

const nextConfig: NextConfig = {
eslint: {
    ignoreDuringBuilds: true,
   },
  reactStrictMode: true,
  async redirects() {
    return [
      { source: "/become-agent", destination: "/become-a-runner", permanent: true },
      ...appRedirects.filter(([, origin]) => origin).map(([source, origin, path]) => ({
        source,
        destination: `${origin}${path}`,
        permanent: false,
      })),
    ];
  },
  transpilePackages: ["@tsumi/shared", "@tsumi/ui"],
  allowedDevOrigins: ["192.168.100.12"],
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000",
    NEXT_PUBLIC_WS_URL: process.env.NEXT_PUBLIC_WS_URL || "http://localhost:3001",
    NEXT_PUBLIC_CUSTOMER_APP_URL: customerApp,
    NEXT_PUBLIC_AGENT_APP_URL: agentApp,
  },
};

export default nextConfig;
