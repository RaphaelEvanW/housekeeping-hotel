"use client";

import { useEffect, useId, useRef, useState, type ReactNode, type SubmitEvent, type InputHTMLAttributes } from "react";
import { useRouter } from "next/navigation";
import { FieldError } from "@/components/field-error";
import { useInventoryForm } from "@/lib/use-inventory-form";
export type WorkspaceAttempt = { url: string; body: string | Blob; contentType: string; acceptCreated: boolean; confirm: (body: unknown) => boolean };
export type WorkspaceFailure = { error: string; message?: string };

export const workspaceInputClass = "mt-2 min-h-11 w-full min-w-0 rounded-md border border-ws-control bg-ws-inset px-3 py-2 text-sm text-ws-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary disabled:opacity-60";
const primary = "inline-flex min-h-11 items-center justify-center rounded-md border border-ws-primary bg-ws-primary px-4 text-sm font-medium text-white hover:bg-ws-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary disabled:cursor-not-allowed disabled:opacity-60";
export class WorkspaceFieldIssue extends Error {
  constructor(public field: string, message: string) { super(message); }
}
export type FormView = { id: string; errors: Record<string, string> };
export function WorkspaceInput({ label, error, id, ...props }: InputHTMLAttributes<HTMLInputElement> & {
  id: string; label: string; error?: string;
}) {
  return <div className="min-w-0">
    <label htmlFor={id} className="block text-sm font-medium text-ws-strong">{label}{props.required ? <span aria-hidden="true"> *</span> : null}</label>
    <input {...props} id={id} aria-invalid={Boolean(error)} aria-describedby={error ? id + "-error" : undefined}
      className={props.className ?? workspaceInputClass} />
    <FieldError id={id + "-error"} message={error} />
  </div>;
}
export function WorkspaceNotes({ id, error, required = true, label = "Catatan" }: {
  id: string; error?: string; required?: boolean; label?: string;
}) {
  return <div>
    <label htmlFor={id} className="block text-sm font-medium text-ws-strong">{label}{required ? <span aria-hidden="true"> *</span> : " (opsional)"}</label>
    <textarea id={id} name="notes" required={required} maxLength={2000} rows={4}
      aria-invalid={Boolean(error)} aria-describedby={id + "-help " + id + "-error"}
      className={workspaceInputClass + " resize-y"} />
    <p id={id + "-help"} className="mt-2 text-xs">Maksimal 2.000 karakter.</p>
    <FieldError id={id + "-error"} message={error} />
  </div>;
}
export function WorkspaceOperationDialog({ title, trigger, triggerClassName = "ws-button-secondary", description, build, parseFailure, children, onSaved }: {
  title: string; trigger: string; description: string; onSaved?: () => void;
  triggerClassName?: string;
  build: (data: FormData, id: string) => Promise<WorkspaceAttempt>;
  parseFailure: (body: unknown, status: number) => WorkspaceFailure | null;
  children: (view: FormView) => ReactNode;
}) {
  const router = useRouter(), id = useId(), validation = useInventoryForm();
  const dialog = useRef<HTMLDialogElement>(null), successButton = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false), attempt = useRef<WorkspaceAttempt | null>(null);
  const [open, setOpen] = useState(false), [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false), [saved, setSaved] = useState(false);
  const [expired, setExpired] = useState(false), [error, setError] = useState("");
  const [extraErrors, setExtraErrors] = useState<Record<string, string>>({});
  const locked = pending || uncertain;
  useEffect(() => {
    if (!open || !dialog.current) return;
    const element = dialog.current, previous = document.activeElement;
    const overflow = document.body.style.overflow;
    element.showModal(); document.body.style.overflow = "hidden";
    return () => {
      element.close(); document.body.style.overflow = overflow;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open]);
  useEffect(() => { if (saved) successButton.current?.focus(); }, [saved]);
  useEffect(() => {
    if (!locked) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [locked]);
  function close() {
    if (inFlight.current || uncertain) return;
    setOpen(false); if (saved) { if (onSaved) onSaved(); else router.refresh(); }
  }
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || saved) return;
    const form = event.currentTarget;
    if (!attempt.current && !validation.validate(form)) return;
    const data = new FormData(form);
    const wasUncertain = uncertain;
    inFlight.current = true; setPending(true); setError(""); setExpired(false); setExtraErrors({});
    let sent = false;
    try {
      attempt.current ??= await build(data, id);
      const request = attempt.current;
      sent = true;
      const response = await fetch(request.url, {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": request.contentType }, body: request.body,
      });
      const body: unknown = await response.json().catch(() => null);
      const successStatus = response.status === 200 ||
        (request.acceptCreated && response.status === 201);
      if (successStatus) {
        if (!request.confirm(body)) throw new Error("Unconfirmed receipt");
        attempt.current = null; setUncertain(false); setSaved(true); return;
      }
      const failure = parseFailure(body, response.status);
      if (!failure) throw new Error("Unconfirmed failure");
      setExpired(response.status === 401);
      if (wasUncertain || failure.error === "RETRY_REQUIRED") {
        setUncertain(true);
        setError("Data tetap dikunci. " + (failure.message ?? "Periksa penyimpanan kembali setelah kendala teratasi."));
        return;
      }
      attempt.current = null;
      setError(failure.message ?? (response.status === 401
        ? "Sesi Anda berakhir. Masuk kembali untuk melanjutkan."
        : "Pencatatan ditolak. Periksa data dan akses Anda."));
    } catch (failure) {
      if (sent) {
        setUncertain(true);
        setError("Hasil penyimpanan belum dapat dipastikan. Tetap di halaman ini dan periksa penyimpanan kembali.");
      } else if (failure instanceof WorkspaceFieldIssue) {
        setExtraErrors({ [failure.field]: failure.message });
        requestAnimationFrame(() => document.getElementById(failure.field)?.focus());
      } else {
        setError(failure instanceof Error ? failure.message : "Data belum dapat disiapkan.");
      }
    } finally { inFlight.current = false; setPending(false); }
  }
  return <>
    <button type="button" aria-haspopup="dialog" className={triggerClassName} onClick={() => {
      attempt.current = null; validation.reset(); setExtraErrors({});
      setError(""); setExpired(false); setSaved(false); setUncertain(false); setOpen(true);
    }}>{trigger}</button>
    {open ? <dialog ref={dialog} aria-labelledby={id + "-title"} aria-describedby={id + "-description"}
      onKeyDown={event => { if (event.key === "Escape") event.stopPropagation(); }}
      onCancel={event => { event.preventDefault(); close(); }}
      className="fixed inset-0 m-auto max-h-[calc(100svh-2rem)] w-[calc(100%-2rem)] max-w-xl flex-col overflow-hidden rounded-lg bg-ws-surface p-0 text-ws-text backdrop:bg-black/40 open:flex">
      <header className="flex shrink-0 items-start justify-between gap-3 border-b border-ws-divider px-5 py-4 sm:px-7">
        <div className="min-w-0"><h2 id={id + "-title"} className="font-heading text-lg font-semibold text-ws-strong">{title}</h2>
          <p id={id + "-description"} className="mt-2 text-sm leading-6">{description}</p></div>
        <button type="button" disabled={locked} onClick={close} className="ws-button-secondary">Tutup</button>
      </header>
      {saved ? <>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7">
          <p role="status" className="text-sm text-ws-success">Pencatatan berhasil disimpan.</p>
          <p className="mt-2 text-sm">Kembali untuk melihat status dan riwayat terbaru.</p>
        </div>
        <footer className="flex shrink-0 justify-end border-t border-ws-divider px-5 py-4 sm:px-7">
          <button ref={successButton} type="button" onClick={close} className={primary}>Kembali ke riwayat</button>
        </footer>
      </> : <form method="post" noValidate onSubmit={submit} aria-busy={pending}
        onInput={event => {
          validation.onInput(event);
          const target = event.target;
          if (target instanceof HTMLElement) setExtraErrors(previous => ({ ...previous, [target.id]: "" }));
        }} className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-7">
          <fieldset disabled={locked} inert={locked} className="min-w-0 space-y-5">
            {children({ id, errors: { ...validation.errors, ...Object.fromEntries(Object.entries(extraErrors).filter(([, message]) => Boolean(message))) } })}
          </fieldset>
          {error ? <p role="alert" className="mt-4 text-sm leading-6 text-ws-danger">{error}</p> : null}
          {expired ? <a href="/login" target="_blank" rel="noopener noreferrer" className="ws-button-secondary mt-3">Masuk kembali (tab baru)</a> : null}
        </div>
        <footer className="flex shrink-0 flex-wrap justify-end gap-3 border-t border-ws-divider px-5 py-4 sm:px-7">
          <button type="button" onClick={close} disabled={locked} className="ws-button-secondary">Batal</button>
          <button type="submit" disabled={pending} className={primary}>{pending ? "Menyimpan…" : uncertain ? "Periksa penyimpanan" : "Simpan"}</button>
        </footer>
      </form>}
    </dialog> : null}
  </>;
}
