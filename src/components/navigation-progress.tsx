"use client";

import { useEffect, useRef, useState, useCallback, useTransition } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Global loading overlay + progress bar.
 *
 * Covers ALL loading scenarios:
 * 1. Link clicks (internal navigation via <a>)
 * 2. Form submissions (server actions)
 * 3. Button clicks that trigger fetch or server actions
 *
 * Uses `pointer-events: none` on the overlay so it doesn't block
 * scroll, but we disable interactive elements while loading.
 */
export function NavigationProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const loadingRef = useRef(false);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
  }, []);

  const startLoading = useCallback(() => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    setProgress(15);
    clearTimers();
    timersRef.current.push(setTimeout(() => setProgress(30), 100));
    timersRef.current.push(setTimeout(() => setProgress(50), 400));
    timersRef.current.push(setTimeout(() => setProgress(65), 1000));
    timersRef.current.push(setTimeout(() => setProgress(78), 2500));
    timersRef.current.push(setTimeout(() => setProgress(85), 5000));
    // Safety timeout: force stop after 20s
    timersRef.current.push(setTimeout(() => stopLoading(), 20000));
  }, [clearTimers]);

  const stopLoading = useCallback(() => {
    clearTimers();
    loadingRef.current = false;
    setProgress(100);
    const done = setTimeout(() => {
      setLoading(false);
      setProgress(0);
    }, 250);
    timersRef.current.push(done);
  }, [clearTimers]);

  // Stop loading when pathname/searchParams change (page navigated)
  useEffect(() => {
    if (loadingRef.current) {
      stopLoading();
    }
  }, [pathname, searchParams, stopLoading]);

  // Intercept link clicks
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      const target = e.target as HTMLElement;

      // Find closest anchor
      const anchor = target.closest?.("a");
      if (anchor) {
        const href = anchor.getAttribute("href");
        if (!href) return;
        if (href.startsWith("http") || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) return;
        if (anchor.getAttribute("target") === "_blank") return;
        if (anchor.hasAttribute("download")) return;

        // Skip same-page links
        const currentPath = pathname + (searchParams.toString() ? `?${searchParams.toString()}` : "");
        if (href === currentPath || href === pathname) return;

        startLoading();
        return;
      }

      // Find closest button with type="submit" inside a form (server action)
      const button = target.closest?.("button[type='submit'], button:not([type])");
      if (button) {
        const form = button.closest("form");
        if (form?.getAttribute("action") || form?.hasAttribute("action")) {
          startLoading();
          return;
        }
      }
    }

    // Intercept form submissions
    function handleSubmit() {
      startLoading();
    }

    document.addEventListener("click", handleClick, { capture: true });
    document.addEventListener("submit", handleSubmit, { capture: true });

    return () => {
      document.removeEventListener("click", handleClick, { capture: true });
      document.removeEventListener("submit", handleSubmit, { capture: true });
    };
  }, [pathname, searchParams, startLoading]);

  // Also watch for DOM changes to detect when server action completes
  // (page content re-renders after revalidatePath)
  useEffect(() => {
    if (!loading) return;

    const main = document.querySelector("main");
    if (!main) return;

    const observer = new MutationObserver(() => {
      if (loadingRef.current) {
        // Delay slightly to ensure render is complete
        setTimeout(() => stopLoading(), 100);
      }
    });

    observer.observe(main, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [loading, stopLoading]);

  // Cleanup
  useEffect(() => () => clearTimers(), [clearTimers]);

  if (!loading && progress === 0) return null;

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
      {/* Full-screen overlay — blocks interaction */}
      {loading && (
        <div className="fixed inset-0 z-[99] flex items-start justify-center bg-background/50 pt-[30vh] backdrop-blur-[2px]">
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
