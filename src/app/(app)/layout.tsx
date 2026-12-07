import { Suspense } from "react";
import Link from "next/link";
import { LogOut, Radar } from "lucide-react";
import { SidebarNav } from "@/components/sidebar-nav";
import { NavigationProgress } from "@/components/navigation-progress";
import { connection } from "next/server";
import { getSessionContext, isAdmin } from "@/lib/auth";

async function SidebarBody() {
  // Tell Next.js this is dynamic — Supabase auth uses Date.now() internally
  await connection();
  const ctx = await getSessionContext();
  const initials = (ctx.fullName ?? ctx.email)
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

  return (
    <>
      <SidebarNav showAdmin={isAdmin(ctx)} />
      <div className="border-t border-white/10 p-3">
        <div className="flex items-center gap-2.5 rounded-md px-2 py-1.5">
          <span
            aria-hidden
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-sidebar-active text-xs font-semibold text-sidebar-active-foreground"
          >
            {initials}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-sidebar-active-foreground">{ctx.fullName ?? ctx.email}</p>
            <p className="truncate text-xs text-sidebar-foreground">
              {ctx.isSuperAdmin ? "Super admin" : ctx.role === "org_admin" ? "Org admin" : "BA"} · {ctx.orgName}
            </p>
          </div>
          <form action="/auth/signout" method="post">
            <button
              type="submit"
              aria-label="Sign out"
              title="Sign out"
              className="flex size-9 cursor-pointer items-center justify-center rounded-md text-sidebar-foreground transition-colors duration-150 hover:bg-sidebar-active hover:text-sidebar-active-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <LogOut aria-hidden className="size-4" />
            </button>
          </form>
        </div>
      </div>
    </>
  );
}

function SidebarSkeleton() {
  return (
    <div className="flex-1 space-y-2 px-3 py-4" aria-hidden>
      {Array.from({ length: 10 }).map((_, i) => (
        <div key={i} className="h-7 rounded-md bg-sidebar-active/60" />
      ))}
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="animate-pulse space-y-4" aria-busy="true" aria-label="Loading">
      <div className="h-7 w-48 rounded bg-muted" />
      <div className="h-4 w-96 rounded bg-muted" />
      <div className="h-64 rounded-lg bg-muted" />
    </div>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen">
      <Suspense fallback={null}>
        <NavigationProgress />
      </Suspense>
      <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col bg-sidebar">
        <Link
          href="/dashboard"
          className="flex h-14 items-center gap-2.5 border-b border-white/10 px-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Radar aria-hidden className="size-4" />
          </span>
          <span className="text-sm font-semibold text-white">Lead Research</span>
        </Link>
        <Suspense fallback={<SidebarSkeleton />}>
          <SidebarBody />
        </Suspense>
      </aside>
      <main className="min-w-0 flex-1 px-8 py-7">
        <div className="mx-auto max-w-7xl">
          <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
        </div>
      </main>
    </div>
  );
}
