"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { Logo } from "./Logo";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signup = mode === "signup";

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      if (signup) await api.signup({ name: String(f.get("name")), email: String(f.get("email")), password: String(f.get("password")) });
      else await api.login({ email: String(f.get("email")), password: String(f.get("password")) });
      router.replace("/app");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't reach the server. Check your connection and try again.");
      setBusy(false);
    }
  }

  const input =
    "mt-1.5 block w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-ink placeholder:text-muted/70 focus:border-ink focus:outline-none focus:ring-2 focus:ring-marker";

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-5 py-12">
      <div className="w-full max-w-sm">
        <Logo />
        <h1 className="mt-8 font-display text-3xl font-semibold tracking-tight">{signup ? "Create your account" : "Sign in"}</h1>
        <p className="mt-2 text-ink-soft">{signup ? "Your documents are visible only to you." : "Welcome back. Your documents are where you left them."}</p>

        <form onSubmit={onSubmit} className="mt-8 space-y-4" noValidate={false}>
          {signup && (
            <label className="block text-sm font-medium">
              Name
              <input name="name" required maxLength={80} autoComplete="name" className={input} />
            </label>
          )}
          <label className="block text-sm font-medium">
            Email
            <input name="email" type="email" required autoComplete="email" className={input} />
          </label>
          <label className="block text-sm font-medium">
            Password
            <input
              name="password"
              type="password"
              required
              minLength={signup ? 8 : 1}
              autoComplete={signup ? "new-password" : "current-password"}
              className={input}
            />
            {signup && <span className="mt-1 block text-xs font-normal text-muted">At least 8 characters.</span>}
          </label>

          {error && (
            <p role="alert" className="rounded-xl bg-danger/8 px-3.5 py-2.5 text-sm text-danger">
              {error}
            </p>
          )}

          <button
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-ink py-3 font-medium text-white hover:bg-ink-soft disabled:opacity-60"
          >
            {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
            {signup ? "Create account" : "Sign in"}
          </button>
        </form>

        <p className="mt-6 text-sm text-ink-soft">
          {signup ? "Already have an account? " : "New to Cited? "}
          <Link href={signup ? "/login" : "/signup"} className="font-medium text-ink underline underline-offset-4">
            {signup ? "Sign in" : "Create an account"}
          </Link>
        </p>
      </div>
    </div>
  );
}
