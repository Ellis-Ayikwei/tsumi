"use client";


import Link from "next/link";
import { AuthShell } from "@tsumi/ui/components/auth-shell";
import { Logo } from "@tsumi/ui/components/logo";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, AuthAPI, setAuthTokens } from "@/lib/api";
import { safeNext } from "@/lib/errand-draft";

export default function SignupPage() {
  const router = useRouter();
  const [form, setForm] = useState({
    first_name: "",
    last_name: "",
    email: "",
    phone: "",
    password: "",
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Where the customer was heading, e.g. back to a half-posted errand. Read after mount (browser only).
  const [next, setNext] = useState<string | null>(null);
  useEffect(() => setNext(new URLSearchParams(window.location.search).get("next")), []);
  const nextQuery = next ? `?next=${encodeURIComponent(next)}` : "";

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await AuthAPI.register({
        email: form.email,
        phone_number: form.phone || undefined,
        first_name: form.first_name,
        last_name: form.last_name,
        password: form.password,
        user_type: "customer",
      });
      setAuthTokens(res.access, res.refresh);
      router.push(safeNext(next, "/dashboard"));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create your account. Try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 py-12 text-gray-900 dark:text-white md:px-8">
        <Link href="/" className="mb-12 self-start">
          <Logo className="h-7 w-auto" />
        </Link>
        <h1 className="mb-8 text-4xl font-bold tracking-tight">Create account</h1>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="first_name" className="mb-1.5 block text-sm font-medium">First name</label>
              <input
                id="first_name"
                value={form.first_name}
                onChange={(e) => setForm({ ...form, first_name: e.target.value })}
                required
                className="h-12 w-full rounded-xl border-2 border-transparent bg-gray-100 px-4 outline-none focus:border-gray-900 dark:bg-gray-800 dark:focus:border-white"
              />
            </div>
            <div>
              <label htmlFor="last_name" className="mb-1.5 block text-sm font-medium">Last name</label>
              <input
                id="last_name"
                value={form.last_name}
                onChange={(e) => setForm({ ...form, last_name: e.target.value })}
                required
                className="h-12 w-full rounded-xl border-2 border-transparent bg-gray-100 px-4 outline-none focus:border-gray-900 dark:bg-gray-800 dark:focus:border-white"
              />
            </div>
          </div>
          <div>
            <label htmlFor="email" className="mb-1.5 block text-sm font-medium">Email</label>
            <input
              id="email"
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              required
              className="h-12 w-full rounded-xl border-2 border-transparent bg-gray-100 px-4 outline-none focus:border-gray-900 dark:bg-gray-800 dark:focus:border-white"
            />
          </div>
          <div>
            <label htmlFor="phone" className="mb-1.5 block text-sm font-medium">Phone Number</label>
            <input
              id="phone"
              type="tel"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="024 123 4567"
              className="h-12 w-full rounded-xl border-2 border-transparent bg-gray-100 px-4 outline-none focus:border-gray-900 dark:bg-gray-800 dark:focus:border-white"
            />
          </div>
          <div>
            <label htmlFor="password" className="mb-1.5 block text-sm font-medium">Password</label>
            <input
              id="password"
              type="password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              required
              className="h-12 w-full rounded-xl border-2 border-transparent bg-gray-100 px-4 outline-none focus:border-gray-900 dark:bg-gray-800 dark:focus:border-white"
            />
          </div>
          {error && <p className="text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="h-12 w-full rounded-xl bg-gray-900 font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50 dark:bg-white dark:text-gray-900"
          >
            {loading ? "Creating..." : "Create account"}
          </button>
        </form>
        <p className="text-sm text-gray-600 dark:text-gray-400 mt-4">
          Already have an account? <Link href={`/auth/login${nextQuery}`} className="underline hover:text-gray-900 dark:hover:text-white">Sign in</Link>
        </p>
      </div>
    </AuthShell>
  );
}