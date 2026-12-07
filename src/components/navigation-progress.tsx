"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Navigation progress bar + "Loading…" overlay.
 *
 * START: intercepts clicks on internal <a> links.
 * END: watches for DOM mutations in the main content area, which fire
 * when the actual page component renders — not when the pathname changes
 * (which happens instantly with Partial Prerendering, before content loads).
 */
export function NavigationProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isNavigating, setIsNavigating] = useState(false);
  const [progress, setProgress] = useState(0);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const navigatingToRef = useRef<string | null>(null);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
  }, []);

  const finishNavigation = useCallback(() => {
    clearTimers();
    navigatingToRef.current = null;
    setProgress(100);
    const done = setTimeout(() => {
      setIsNavigating(false);
      setProgress(0);
    }, 300);
    timersRef.current.push(done);
  }, [clearTimers]);

  // Watch for content changes via MutationObserver.
  // When we're navigating and the main content area's DOM changes
  // (meaning the new page rendered), finish the navigation.
  useEffect(() => {
    if (!isNavigating) return;

    const main = document.querySelector("main");
    if (!main) return;

    const observer = new MutationObserver(() => {
      // DOM changed in main — the new page content has rendered
      if (navigatingToRef.current) {
        finishNavigation();
      }
    });

    observer.observe(main, { childList: true, subtree: true });

    return () => observer.disconnect();
  }, [isNavigating, finishNavigation]);

  // Also finish when pathname actually changes (fallback)
  useEffect(() => {
    if (isNavigating && navigatingToRef.current) {
      // Check if we arrived at the target
      const current = pathname + searchParams.toString();
      if (current !== navigatingToRef.current) {
        // Delay slightly to let content render
        const t = setTimeout(finishNavigation, 200);
        timersRef.current.push(t);
      }
    }
  }, [pathname, searchParams, isNavigating, finishNavigation]);

  // Listen for navigation START
  useEffect(() => {
    function startNavigation(href: string) {
      if (isNavigating) return;
      navigatingToRef.current = href;
      setIsNavigating(true);
      setProgress(15);
      clearTimers();
      timersRef.current.push(setTimeout(() => setProgress(30), 80));
      timersRef.current.push(setTimeout(() => setProgress(50), 300));
      timersRef.current.push(setTimeout(() => setProgress(65), 800));
      timersRef.current.push(setTimeout(() => setProgress(75), 1500));
      timersRef.current.push(setTimeout(() => setProgress(82), 3000));
      timersRef.current.push(setTimeout(() => setProgress(88), 5000));
      // Safety timeout
      timersRef.current.push(setTimeout(() => {
        setIsNavigating(false);
        setProgress(0);
        navigatingToRef.current = null;
      }, 15000));
    }

    function handleClick(e: MouseEvent) {
      const anchor = (e.target as HTMLElement)?.closest?.("a");
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href) return;
      if (href.startsWith("http") || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) return;
      if (anchor.getAttribute("target") === "_blank") return;
      if (anchor.hasAttribute("download")) return;

      // Skip if same page
      const currentPath = pathname + (searchParams.toString() ? `?${searchParams.toString()}` : "");
      if (href === currentPath || href === pathname) return;

      startNavigation(href);
    }

    document.addEventListener("click", handleClick, { capture: true });
    return () => {
      document.removeEventListener("click", handleClick, { capture: true });
    };
  }, [pathname, searchParams, isNavigating, clearTimers]);

  // Cleanup on unmount
  useEffect(() => () => clearTimers(), [clearTimers]);

  if (!isNavigating && progress === 0) return null;

  return (
    <>
      {/* Top progress bar */}
      <div className="fixed inset-x-0 top-0 z-[100] h-1">
        <div
          className="h-full bg-primary shadow-sm shadow-primary/30 transition-all ease-out"
          style={{
            width: `${progress}%`,
            transitionDuration: progress === 100 ? "150ms" : "500ms",
            opacity: progress > 0 ? 1 : 0,
          }}
        />
      </div>
      {/* Overlay with spinner */}
      {isNavigating && (
        <div className="pointer-events-none fixed inset-0 z-[99] flex items-start justify-center bg-background/40 pt-[30vh] backdrop-blur-[1px]">
          <div className="flex items-center gap-2.5 rounded-full bg-card px-5 py-2.5 shadow-lg ring-1 ring-border/50">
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
