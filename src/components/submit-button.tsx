"use client";

import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";

/**
 * Drop-in replacement for <Button type="submit"> inside a <form>.
 * Automatically shows a spinner and disables while the form action is pending.
 */
export function SubmitButton({ children, loadingText, ...props }: ButtonProps & { loadingText?: string }) {
  const { pending } = useFormStatus();

  return (
    <Button type="submit" disabled={pending || props.disabled} {...props}>
      {pending ? (
        <>
          <Loader2 className="size-3.5 animate-spin" />
          {loadingText ?? "Processing…"}
        </>
      ) : (
        children
      )}
    </Button>
  );
}
