"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BarChart3,
  BookOpen,
  Building2,
  FileUp,
  History,
  LayoutDashboard,
  ListChecks,
  Mail,
  Megaphone,
  PlugZap,
  Radar,
  Send,
  Users,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

type NavItem = { href: string; label: string; icon: LucideIcon; exact?: boolean };

const workspace: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/leads", label: "Leads", icon: ListChecks, exact: true },
  { href: "/leads/upload", label: "Upload leads", icon: FileUp },
  { href: "/leads/imports", label: "Import history", icon: History },
  { href: "/research", label: "Research queue", icon: Radar },
  { href: "/campaigns", label: "Campaigns", icon: Megaphone },
  { href: "/emails", label: "Email review", icon: Mail },
  { href: "/sequences", label: "Sequences", icon: Send },
  { href: "/case-studies", label: "Case studies", icon: BookOpen },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
];

const admin: NavItem[] = [
  { href: "/team", label: "Team", icon: Users },
  { href: "/settings", label: "Organisation", icon: Building2 },
  { href: "/integrations", label: "API & integrations", icon: PlugZap },
  { href: "/activity", label: "Activity log", icon: Activity },
];

function isActive(pathname: string, item: NavItem) {
  if (item.exact) return pathname === item.href || /^\/leads\/[0-9a-f-]{36}/.test(pathname);
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

function NavList({ items, pathname }: { items: NavItem[]; pathname: string }) {
  return (
    <ul className="space-y-0.5">
      {items.map((item) => {
        const active = isActive(pathname, item);
        const Icon = item.icon;
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "bg-sidebar-active font-medium text-sidebar-active-foreground"
                  : "text-sidebar-foreground hover:bg-sidebar-active/60 hover:text-sidebar-active-foreground",
              )}
            >
              <Icon aria-hidden className="size-4 shrink-0" />
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function SidebarNav({ showAdmin }: { showAdmin: boolean }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
      <NavList items={workspace} pathname={pathname} />
      {showAdmin ? (
        <div>
          <p className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/70">
            Admin
          </p>
          <NavList items={admin} pathname={pathname} />
        </div>
      ) : null}
    </nav>
  );
}
