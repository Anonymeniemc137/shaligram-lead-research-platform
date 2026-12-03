import type { Metadata } from "next";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "No access" };

export default function NoAccessPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-md rounded-lg border border-border bg-card p-6">
        <ShieldAlert aria-hidden className="size-6 text-warning" />
        <h1 className="mt-3 text-lg font-semibold text-foreground">You don’t have access yet</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          You signed in successfully, but your email address hasn’t been invited to an organisation. Ask your
          organisation admin to invite the exact email you signed in with, then sign in again.
        </p>
        <form action="/auth/signout" method="post" className="mt-6">
          <Button type="submit" variant="secondary">
            Sign out
          </Button>
        </form>
      </div>
    </main>
  );
}
