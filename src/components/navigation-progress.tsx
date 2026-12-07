"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Navigation progress bar + overlay.
 *
 * Detects navigation START by intercepting clicks on <a> elements
 * pointing to internal routes. Detects navigation END by watching
 * pathname/searchParams changes.
 *
 * The overlay stays visible until the destination page is fully loaded.
 */
export function NavigationProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isNavigating, setIsNavigating] = useState(false);
  const [progress, setProgress] = useState(0);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const prevPathRef = useRef(pathname + "?" + searchParams.toString());

  // Clear all timers
  const clearTimers = () => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
  };

  // Navigation ENDED — pathname or searchParams changed
  useEffect(() => {
    const current = pathname + "?" + searchParams.toString();
    if (current !== prevPathRef.current) {
      // Route changed — navigation complete
      clearTimers();
      setProgress(100);
      const done = setTimeout(() => {
        setIsNavigating(false);
        setProgress(0);
      }, 400);
      timersRef.current.push(done);
    }
    prevPathRef.current = current;
  }, [pathname, searchParams]);

  // Listen for navigation START (clicks on internal links)
  useEffect(() => {
    function startNavigation() {
      if (isNavigating) return; // already navigating
      setIsNavigating(true);
      setProgress(15);
      clearTimers();
      // Animate progress forward in steps
      timersRef.current.push(setTimeout(() => setProgress(35), 100));
      timersRef.current.push(setTimeout(() => setProgress(55), 400));
      timersRef.current.push(setTimeout(() => setProgress(70), 1000));
      timersRef.current.push(setTimeout(() => setProgress(80), 2000));
      timersRef.current.push(setTimeout(() => setProgress(88), 4000));
      // Safety: if navigation takes >12s, hide the overlay
      timersRef.current.push(setTimeout(() => {
        setIsNavigating(false);
        setProgress(0);
      }, 12000));
    }

    function handleClick(e: MouseEvent) {
      // Find the closest <a> tag
      const anchor = (e.target as HTMLElement)?.closest?.("a");
      if (!anchor) return;

      const href = anchor.getAttribute("href");
      if (!href) return;

      // Skip external, hash-only, mailto, tel, download, new-tab links
      if (href.startsWith("http") || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) return;
      if (anchor.getAttribute("target") === "_blank") return;
      if (anchor.hasAttribute("download")) return;

      // Skip if same as current page
      const current = pathname + (searchParams.toString() ? `?${searchParams.toString()}` : "");
      if (href === current || href === pathname) return;

      startNavigation();
    }

    function handleSubmit(e: Event) {
      const form = e.target as HTMLFormElement;
      // Only for forms that navigate (GET forms, or POST to a page route)
      if (form.method === "get" || form.getAttribute("action")?.startsWith("/")) {
        startNavigation();
      }
    }

    document.addEventListener("click", handleClick, { capture: true });
    document.addEventListener("submit", handleSubmit, { capture: true });

    return () => {
      document.removeEventListener("click", handleClick, { capture: true });
      document.removeEventListener("submit", handleSubmit, { capture: true });
      clearTimers();
    };
  }, [pathname, searchParams, isNavigating]);

  if (!isNavigating && progress === 0) return null;

  return (
    <>
      {/* Top progress bar */}
      <div className="fixed inset-x-0 top-0 z-[100] h-1">
        <div
          className="h-full bg-primary shadow-sm shadow-primary/30 transition-all ease-out"
          style={{
            width: `${progress}%`,
            transitionDuration: progress === 100 ? "200ms" : "600ms",
            opacity: progress > 0 ? 1 : 0,
          }}
        />
      </div>
      {/* Overlay */}
      {isNavigating && (
        <div
          className="fixed inset-0 z-[99] flex items-start justify-center bg-background/40 pt-[30vh] backdrop-blur-[2px]"
          style={{ pointerEvents: "none" }}
        >
          <div className="flex items-center gap-2 rounded-full bg-card px-4 py-2 shadow-lg ring-1 ring-border">
            <svg className="size-4 animate-spin text-primary" viewBox="0 0 24 24" fill="none">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            <span className="text-sm font-medium text-foreground">Loading…</span>
          </div>
        </div>
      )}
    </>
  );
}
