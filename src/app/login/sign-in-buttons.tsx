"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";

type Provider = "azure" | "google";

function MicrosoftLogo() {
  return (
    <svg aria-hidden viewBox="0 0 21 21" className="size-4">
      <rect x="1" y="1" width="9" height="9" fill="#f25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
      <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  );
}

function GoogleLogo() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-4">
      <path fill="#4285F4" d="M22.6 12.3c0-.8-.1-1.5-.2-2.3H12v4.3h6a5 5 0 0 1-2.2 3.4v2.8h3.6c2-1.9 3.2-4.7 3.2-8.2z" />
      <path fill="#34A853" d="M12 23c3 0 5.5-1 7.4-2.7l-3.6-2.8c-1 .7-2.3 1.1-3.8 1.1-2.9 0-5.4-2-6.3-4.6H2v2.9A11 11 0 0 0 12 23z" />
      <path fill="#FBBC05" d="M5.7 14c-.2-.7-.4-1.4-.4-2s.1-1.4.4-2V7.1H2A11 11 0 0 0 1 12c0 1.8.4 3.5 1.2 4.9L5.7 14z" />
      <path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2 7.1L5.7 10c.9-2.6 3.4-4.6 6.3-4.6z" />
    </svg>
  );
}

export function SignInButtons() {
  const params = useSearchParams();
  const [pending, setPending] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(params.get("error"));

  async function signIn(provider: Provider) {
    setPending(provider);
    setError(null);
    const next = params.get("next") ?? "/dashboard";
    const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;
    const { error: signInError } = await createClient().auth.signInWithOAuth({
      provider,
      // Sign-in only needs identity. Mailbox (send/read) permissions are requested
      // separately when the BA connects their mailbox for sending.
      options: { redirectTo, scopes: "email" },
    });
    if (signInError) {
      setError(signInError.message);
      setPending(null);
    }
  }

  return (
    <div className="mt-6 space-y-3">
      <Button variant="secondary" size="lg" className="w-full" disabled={pending !== null} onClick={() => signIn("azure")}>
        {pending === "azure" ? <Loader2 className="animate-spin" aria-hidden /> : <MicrosoftLogo />}
        Continue with Microsoft 365
      </Button>
      <Button variant="secondary" size="lg" className="w-full" disabled={pending !== null} onClick={() => signIn("google")}>
        {pending === "google" ? <Loader2 className="animate-spin" aria-hidden /> : <GoogleLogo />}
        Continue with Google
      </Button>
      {error ? (
        <p role="alert" className="rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
