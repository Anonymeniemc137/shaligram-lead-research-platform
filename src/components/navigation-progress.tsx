"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Full-page navigation progress indicator.
 * Shows a top progress bar + subtle overlay when navigating between pages.
 * Uses pathname + searchParams changes to detect navigation start/end.
 */
export function NavigationProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isNavigating, setIsNavigating] = useState(false);
  const [progress, setProgress] = useState(0);

  // When pathname or search params change, navigation is complete
  useEffect(() => {
    setIsNavigating(false);
    setProgress(100);
    const timer = setTimeout(() => setProgress(0), 300);
    return () => clearTimeout(timer);
  }, [pathname, searchParams]);

  // Listen for click events on links and form submissions
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      const target = (e.target as HTMLElement)?.closest("a");
      if (!target) return;
      const href = target.getAttribute("href");
      if (!href || href.startsWith("http") || href.startsWith("#") || href.startsWith("mailto:")) return;
      if (target.getAttribute("target") === "_blank") return;
      // This is an internal navigation
      setIsNavigating(true);
      setProgress(30);
      // Simulate progress
      const t1 = setTimeout(() => setProgress(60), 200);
      const t2 = setTimeout(() => setProgress(80), 600);
      return () => { clearTimeout(t1); clearTimeout(t2); };
    }

    function handleSubmit() {
      setIsNavigating(true);
      setProgress(30);
      setTimeout(() => setProgress(60), 200);
      setTimeout(() => setProgress(80), 600);
    }

    document.addEventListener("click", handleClick, { capture: true });
    document.addEventListener("submit", handleSubmit, { capture: true });
    return () => {
      document.removeEventListener("click", handleClick, { capture: true });
      document.removeEventListener("submit", handleSubmit, { capture: true });
    };
  }, []);

  if (!isNavigating && progress === 0) return null;

  return (
    <>
      {/* Top progress bar */}
      <div className="fixed inset-x-0 top-0 z-[100] h-0.5">
        <div
          className="h-full bg-primary transition-all duration-300 ease-out"
          style={{ width: `${progress}%`, opacity: progress > 0 && progress < 100 ? 1 : 0 }}
        />
      </div>
      {/* Subtle overlay — pointer-events none so users can still interact */}
      {isNavigating && (
        <div className="pointer-events-none fixed inset-0 z-[99] bg-background/30 backdrop-blur-[1px] transition-opacity duration-200" />
      )}
    </>
  );
}
