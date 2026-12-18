"use client";

import Link, { useLinkStatus } from "next/link";
import { useEffect, type ComponentProps, type ReactNode } from "react";

import { useLiveFilterScope } from "@/components/live-filters";

/**
 * Link content plus a spinner shown while the linked page loads. The label fades instead of being
 * replaced and the spinner is overlaid, so the button never changes size. It also tells the
 * surrounding LiveFilterScope (if any) to dim the list.
 */
function PendingContent({ children }: { children: ReactNode }) {
  const { pending } = useLinkStatus();
  const scope = useLiveFilterScope();
  const setLinkPending = scope?.setLinkPending;

  useEffect(() => {
    setLinkPending?.(pending);
    return () => setLinkPending?.(false);
  }, [pending, setLinkPending]);

  return (
    <>
      <span className={`inline-flex items-center justify-center transition-opacity duration-150 motion-reduce:transition-none ${pending ? "opacity-25" : ""}`}>
        {children}
      </span>
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity duration-150 motion-reduce:transition-none ${pending ? "opacity-100" : "opacity-0"}`}
      >
        <svg viewBox="0 0 24 24" className="size-5 animate-spin text-ws-primary motion-reduce:animate-pulse" fill="none">
          <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
          <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
        </svg>
      </span>
      {pending ? <span role="status" className="sr-only">Memuat…</span> : null}
    </>
  );
}

/** A Link with loading feedback inside itself, for pagination and other "load more of the list" controls. */
export function PendingLink({ children, className = "", ...props }: ComponentProps<typeof Link>) {
  return (
    <Link {...props} className={`${className} relative`}>
      <PendingContent>{children}</PendingContent>
    </Link>
  );
}
