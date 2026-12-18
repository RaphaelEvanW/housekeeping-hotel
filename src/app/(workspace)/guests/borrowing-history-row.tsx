"use client";

import { useId, useRef, useState, type ReactNode } from "react";

import { WorkspaceControlIcon } from "@/components/workspace-control-icon";

export function BorrowingHistoryRow({
  name, meta, status, children,
}: {
  name: string;
  meta: string;
  status: string;
  children: ReactNode;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  return (
    <>
      <button ref={trigger} type="button" aria-haspopup="dialog"
        onClick={() => {
          dialog.current?.showModal();
          setOpen(true);
        }}
        className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left hover:bg-ws-inset focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ws-primary md:px-5">
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-semibold text-ws-strong">{name}</span>
          <span className="mt-1 block break-words text-xs">{meta}</span>
        </span>
        <span className="max-w-[40%] rounded bg-ws-inset px-2 py-1 text-xs">{status}</span>
        <WorkspaceControlIcon name="caretRight" />
      </button>

      <dialog ref={dialog} aria-labelledby={id}
        onClose={() => {
          setOpen(false);
          trigger.current?.focus({ preventScroll: true });
        }}
        className="fixed inset-0 m-auto max-h-[calc(100svh-2rem)] w-[calc(100%-2rem)] max-w-2xl overflow-hidden rounded-lg bg-ws-surface p-0 text-ws-text backdrop:bg-black/35 open:flex open:flex-col">
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-ws-divider p-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-ws-primary">Detail &amp; foto</p>
            <h3 id={id} className="mt-1 break-words text-lg font-semibold text-ws-strong">{name}</h3>
            <p className="mt-1 break-words text-xs">{meta}</p>
          </div>
          <button type="button" aria-label="Tutup detail pinjaman"
            onClick={() => dialog.current?.close()}
            className="ws-button-secondary size-11 shrink-0 p-0">
            <WorkspaceControlIcon name="close" />
          </button>
        </header>
        {open ? <div className="min-h-0 overflow-y-auto overscroll-contain p-4">{children}</div> : null}
      </dialog>
    </>
  );
}
