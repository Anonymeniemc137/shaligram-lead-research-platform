import type { Metadata } from "next";
import { Suspense } from "react";
import { Radar } from "lucide-react";
import { SignInButtons } from "./sign-in-buttons";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Radar aria-hidden className="size-5" />
          </span>
          <span className="text-base font-semibold text-foreground">Lead Research</span>
        </div>
        <div className="rounded-lg border border-border bg-card p-6">
          <h1 className="text-lg font-semibold text-foreground">Sign in</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Use your work account. Emails you approve are sent from this same mailbox.
          </p>
          <Suspense fallback={<div className="mt-6 h-[92px]" />}>
            <SignInButtons />
          </Suspense>
          <p className="mt-6 text-xs leading-relaxed text-muted-foreground">
            Access is by invitation. If you can sign in but see “No access”, ask your organisation admin to invite your
            email address.
          </p>
        </div>
      </div>
    </main>
  );
}
