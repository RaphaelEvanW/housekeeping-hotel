"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

export function CreateAuditDialog() {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [department, setDepartment] = useState<"HK" | "FB">("HK");
  const [auditDate, setAuditDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function open() {
    setError(null);
    dialogRef.current?.showModal();
  }

  function close() {
    if (pending) return;
    dialogRef.current?.close();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/stock-audits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ department, auditDate, notes: notes.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message ?? "Gagal membuat sesi audit.");
        return;
      }
      dialogRef.current?.close();
      router.push(`/audit/${data.audit.id}`);
      router.refresh();
    } catch {
      setError("Gagal terhubung ke server. Coba lagi.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={open}
        className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md bg-ws-primary px-4 text-sm font-medium tracking-[0.01em] text-white transition-colors hover:bg-ws-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary"
      >
        Buat Sesi Audit
      </button>

      <dialog
        ref={dialogRef}
        className="m-auto w-[min(480px,calc(100vw-32px))] rounded-lg border border-ws-divider bg-ws-surface p-6 text-ws-strong shadow-lg backdrop:bg-black/35"
      >
        <div className="flex items-center justify-between border-b border-ws-divider pb-3">
          <h2 className="text-lg font-semibold text-ws-strong">
            Buat Sesi Audit Baru
          </h2>
          <button
            type="button"
            onClick={close}
            aria-label="Tutup dialog"
            className="inline-flex size-11 cursor-pointer items-center justify-center rounded text-ws-text hover:bg-ws-inset"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label htmlFor="audit-dept" className="block text-sm font-medium text-ws-strong">
              Departemen <span aria-hidden="true" className="text-ws-danger">*</span>
            </label>
            <select
              id="audit-dept"
              value={department}
              onChange={(e) => setDepartment(e.target.value as "HK" | "FB")}
              disabled={pending}
              className="mt-1 min-h-11 w-full rounded-md border border-ws-control bg-white px-3 text-sm text-ws-strong"
            >
              <option value="HK">Housekeeping (HK)</option>
              <option value="FB">Food &amp; Beverage (FB)</option>
            </select>
          </div>

          <div>
            <label htmlFor="audit-date" className="block text-sm font-medium text-ws-strong">
              Tanggal Audit <span aria-hidden="true" className="text-ws-danger">*</span>
            </label>
            <input
              id="audit-date"
              type="date"
              required
              value={auditDate}
              onChange={(e) => setAuditDate(e.target.value)}
              disabled={pending}
              className="mt-1 min-h-11 w-full rounded-md border border-ws-control bg-white px-3 text-sm tabular-nums text-ws-strong"
            />
          </div>

          <div>
            <label htmlFor="audit-notes" className="block text-sm font-medium text-ws-strong">
              Catatan <span className="font-normal text-ws-text">(opsional)</span>
            </label>
            <textarea
              id="audit-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={pending}
              placeholder="Contoh: Stock Opname rutin akhir bulan"
              className="mt-1 w-full resize-none rounded-md border border-ws-control bg-white px-3 py-2 text-sm text-ws-strong"
            />
          </div>

          {error ? (
            <p role="alert" className="text-xs font-medium text-ws-danger">
              {error}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={close}
              disabled={pending}
              className="ws-button-secondary px-4"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={pending}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md bg-ws-primary px-4 text-sm font-medium text-white hover:bg-ws-primary-hover disabled:cursor-wait disabled:opacity-60"
            >
              {pending ? "Membuat…" : "Simpan Draft Audit"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
