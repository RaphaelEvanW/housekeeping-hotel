"use client";

import { useCallback, useEffect, useRef, useState, type SubmitEvent } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { WorkspaceControlIcon } from "@/components/workspace-control-icon";
import { ItemFilter } from "../inventory/deactivation-requests/item-filter";
import { UnitPhotoField } from "../inventory/unit-photo-field";
import { SignaturePad } from "@/components/signature-pad";
import { useInventoryForm } from "@/lib/use-inventory-form";
import {
  confirmedStockBorrowing,
  prepareStockBorrowingUpload,
  type StockBorrowingPayload,
} from "@/lib/stock-borrowing-upload";

const primaryClass = "inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-ws-primary bg-ws-primary px-4 text-sm font-medium text-white transition-colors hover:border-ws-primary-hover hover:bg-ws-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary disabled:cursor-not-allowed disabled:opacity-60";
const failureSchema = z.object({ error: z.string(), message: z.string().optional() });
const stockSchema = z.object({
  ready: z.number().int().min(0),
  isAuditFrozen: z.boolean().optional(),
  auditAvailableReserve: z.number().int().nullable().optional(),
});
const MAX_LINES = 100;
const MAX_QUANTITY = 100;

type Item = { id: string; name: string };
type Line = Item & { quantity: string; ready: number };
type Attempt = { payload: StockBorrowingPayload; photos: File[]; signature: Blob };
type Availability = { item: Item; ready: number; limit: number; frozen: boolean } | { item: Item; error: string } | { item: Item; loading: true };

type Props = {
  /** Known visit (guest detail page). Without it the form asks for a room number. */
  visit?: { id: string; primaryGuestName: string | null; roomNumber: string };
  variant?: "button" | "header";
};

const headerButtonClass = "inline-flex min-h-11 items-center justify-center rounded-md bg-ws-primary px-4 text-sm font-medium tracking-[0.01em] whitespace-nowrap text-white transition-colors duration-150 hover:bg-ws-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary motion-reduce:transition-none";

export function IssueBorrowingDialog({ visit, variant = "button" }: Props) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const attempt = useRef<Attempt | null>(null);
  const submitting = useRef(false);
  const validation = useInventoryForm();
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [draftQuantity, setDraftQuantity] = useState("1");
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(0);
  const [pickerKey, setPickerKey] = useState(0);
  const [roomNumber, setRoomNumber] = useState(visit?.roomNumber ?? "");
  const [roomError, setRoomError] = useState("");
  const [signature, setSignature] = useState<Blob | null>(null);
  const [signatureError, setSignatureError] = useState("");
  const [signerName, setSignerName] = useState("");
  const handleSignature = useCallback((png: Blob | null) => { setSignature(png); if (png) setSignatureError(""); }, []);
  const locked = pending || uncertain;
  const totalQuantity = lines.reduce((sum, line) => sum + (Number(line.quantity) || 0), 0);

  useEffect(() => {
    if (!open) return;
    const element = dialog.current!;
    const previousOverflow = document.body.style.overflow;
    const focus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      element.close();
      document.body.style.overflow = previousOverflow;
      if (focus?.isConnected) focus.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!locked) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [locked]);

  function show() {
    attempt.current = null;
    setRoomNumber(visit?.roomNumber ?? "");
    setRoomError("");
    setSignature(null);
    setSignatureError("");
    setSignerName("");
    setLines([]);
    setAvailability(null);
    setDraftQuantity("1");
    setError("");
    setSuccess(0);
    setExpired(false);
    setUncertain(false);
    validation.reset();
    setOpen(true);
  }

  async function choose(item: Item) {
    setAvailability({ item, loading: true });
    setDraftQuantity("1");
    try {
      const response = await fetch("/api/items/" + encodeURIComponent(item.id) + "/stock", { cache: "no-store", credentials: "same-origin" });
      if (!response.ok) throw new Error(String(response.status));
      const stock = stockSchema.parse(await response.json());
      // While the item is frozen for an audit only the reserve may be lent; the server enforces the same cap.
      const lendable = stock.isAuditFrozen === true ? Math.min(stock.ready, stock.auditAvailableReserve ?? 0) : stock.ready;
      const limit = Math.min(MAX_QUANTITY, lendable);
      setAvailability({ item, ready: stock.ready, limit, frozen: stock.isAuditFrozen === true });
    } catch {
      setAvailability({ item, error: "Stok barang belum berhasil dimuat. Pilih barang lagi." });
    }
  }

  function addLine() {
    if (locked || !availability || !("ready" in availability)) return;
    const quantity = Number(draftQuantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > availability.limit) {
      setError("Jumlah harus 1 sampai " + availability.limit + ".");
      return;
    }
    const { item, ready } = availability;
    if (lines.length >= MAX_LINES && !lines.some(line => line.id === item.id)) return;
    setLines(previous => {
      const existing = previous.find(line => line.id === item.id);
      if (!existing) return [...previous, { ...item, quantity: String(quantity), ready }];
      const merged = Math.min(Math.min(MAX_QUANTITY, ready), Number(existing.quantity) + quantity);
      return previous.map(line => line.id === item.id ? { ...line, quantity: String(merged), ready } : line);
    });
    setAvailability(null);
    setPickerKey(value => value + 1);
    setError("");
  }

  function updateQuantity(id: string, value: string) {
    setLines(previous => previous.map(line => line.id === id ? { ...line, quantity: value } : line));
    setError("");
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    if (!attempt.current) {
      if (!visit && !roomNumber.trim()) { setRoomError("Isi nomor kamar."); return; }
      if (!signature) { setSignatureError("Tanda tangan tamu wajib diisi."); return; }
      if (lines.length === 0) { setError("Tambahkan minimal satu jenis barang untuk dipinjamkan."); return; }
      const bad = lines.find(line => {
        const quantity = Number(line.quantity);
        return !Number.isInteger(quantity) || quantity < 1 || quantity > Math.min(MAX_QUANTITY, line.ready);
      });
      if (bad) { setError("Jumlah " + bad.name + " harus 1 sampai " + Math.min(MAX_QUANTITY, bad.ready) + "."); return; }
      if (!validation.validate(event.currentTarget)) return;
      const values = new FormData(event.currentTarget);
      attempt.current = {
        payload: {
          requestId: crypto.randomUUID(),
          ...(visit ? { guestVisitId: visit.id } : { roomNumber: roomNumber.trim() }),
          ...(signerName.trim() ? { signerName: signerName.trim() } : {}),
          lines: lines.map(line => ({ itemId: line.id, quantity: Number(line.quantity) })),
        },
        photos: values.getAll("photo-0").filter((file): file is File => file instanceof File),
        signature,
      };
    }
    const current = attempt.current;
    submitting.current = true;
    setPending(true);
    setError("");
    setExpired(false);
    try {
      let upload: Awaited<ReturnType<typeof prepareStockBorrowingUpload>>;
      try {
        upload = await prepareStockBorrowingUpload(current.payload, current.photos, current.signature);
      } catch (failure) {
        if (!uncertain) attempt.current = null;
        setError(failure instanceof Error ? failure.message : "Unggahan belum dapat disiapkan.");
        return;
      }
      const response = await fetch("/api/stock-borrowings", { method: "POST", headers: { "Content-Type": upload.contentType }, body: upload.body });
      const body: unknown = await response.json().catch(() => null);
      if (response.status === 200 || response.status === 201) {
        if (!confirmedStockBorrowing(body, current.payload)) throw new Error("Unconfirmed borrowing");
        attempt.current = null;
        setUncertain(false);
        setSuccess(current.payload.lines.reduce((sum, line) => sum + line.quantity, 0));
        setOpen(false);
        router.refresh();
        return;
      }
      const failure = failureSchema.safeParse(body);
      if (!failure.success || response.status >= 500) throw new Error("Unconfirmed save");
      const code = failure.data.error;
      if (code === "REQUEST_CONFLICT") {
        setUncertain(true);
        setError("ID peminjaman sudah digunakan. Hubungi pengelola untuk memeriksa hasilnya sebelum membuat peminjaman lain.");
        return;
      }
      const definitive = ["VISIT_UNAVAILABLE", "ITEM_UNAVAILABLE", "STOCK_UNAVAILABLE", "AUDIT_RESERVE_EXCEEDED"];
      const knownRejection = [...definitive, "SIGNATURE_REQUIRED", "INVALID_INPUT", "INVALID_PHOTO", "PHOTOS_REQUIRED", "PAYLOAD_TOO_LARGE"];
      if (response.status >= 400 && response.status < 500 && (knownRejection.includes(code) || response.status === 401 || response.status === 403)) {
        if (!uncertain || definitive.includes(code)) {
          attempt.current = null;
          setUncertain(false);
        }
        setExpired(response.status === 401);
        if (code === "VISIT_UNAVAILABLE") router.refresh();
        setError(response.status === 401 ? "Sesi Anda berakhir. Masuk kembali untuk melanjutkan."
          : response.status === 403 ? "Anda tidak memiliki izin membuat peminjaman."
            : failure.data.message ?? "Periksa kembali jumlah barang dan foto.");
        return;
      }
      throw new Error("Unconfirmed rejection");
    } catch {
      setUncertain(true);
      setError("Hasil penyimpanan belum dapat dipastikan. Jangan tutup halaman. Periksa penyimpanan lagi dengan data dan foto yang sama.");
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  const heading = "text-xs leading-4 font-semibold tracking-wide text-ws-strong uppercase";
  return <>
    <div>
      {variant === "header"
        ? <button type="button" className={headerButtonClass} onClick={show}>+ Peminjaman baru</button>
        : <button type="button" className={primaryClass} onClick={show}><WorkspaceControlIcon name="plus" />Tambah pinjaman</button>}
      {success > 0 ? <p role="status" className={variant === "header" ? "fixed right-4 bottom-4 z-40 rounded-md bg-white px-4 py-3 text-sm text-ws-success shadow-lg" : "mt-2 text-sm text-ws-success"}>{success} barang berhasil dipinjamkan.</p> : null}
    </div>
    {open ? <dialog ref={dialog} aria-labelledby="issue-borrowing-heading" className="fixed inset-0 m-auto h-[calc(100svh-2rem)] max-h-[860px] w-[calc(100%-2rem)] max-w-[880px] flex-col overflow-clip rounded-lg bg-ws-surface p-0 text-ws-text backdrop:bg-black/40 open:flex" onCancel={event => { event.preventDefault(); if (!locked) setOpen(false); }}>
      <form noValidate onSubmit={submit} onInput={validation.onInput} className="flex min-h-0 flex-1 flex-col">
        <header className="shrink-0 border-b border-ws-divider px-5 py-4 sm:px-7">
          <div className="flex items-center justify-between gap-3">
            <h2 id="issue-borrowing-heading" className="text-sm text-ws-text">Tambah pinjaman</h2>
            <button type="button" aria-label="Tutup tambah pinjaman" disabled={locked} onClick={() => setOpen(false)} className="ws-button-secondary size-11 shrink-0 border-transparent bg-transparent p-0 disabled:opacity-50"><WorkspaceControlIcon name="close" /></button>
          </div>
          {visit
            ? <div className="mt-3 rounded-lg bg-ws-inset p-4"><p className="text-xs leading-4 font-semibold tracking-wide text-ws-text uppercase">Kamar penerima</p><p className="mt-1 break-words text-lg font-semibold text-ws-strong tabular-nums">Kamar {visit.roomNumber}</p></div>
            : <div className="mt-3 rounded-lg bg-ws-inset p-4">
              <label htmlFor="issue-room-number" className="block text-sm font-medium text-ws-strong">Nomor kamar <span aria-hidden="true">*</span></label>
              <input id="issue-room-number" value={roomNumber} onChange={event => { setRoomNumber(event.target.value); setRoomError(""); }} maxLength={30} autoComplete="off" disabled={locked} aria-invalid={roomError ? true : undefined} aria-describedby={roomError ? "issue-room-error" : undefined} className="mt-1 min-h-11 w-full max-w-xs rounded-md border border-ws-divider bg-white px-3 text-sm tabular-nums" />
              {roomError ? <p id="issue-room-error" role="alert" className="mt-1 text-sm text-ws-danger">{roomError}</p> : null}
            </div>}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-7">
          <fieldset disabled={locked} className="grid min-w-0 gap-6 disabled:opacity-70 md:grid-cols-2">
            <legend className="sr-only">Pilih jenis barang, jumlah, dan foto</legend>
            <section aria-label="Pilih barang" className="min-w-0 space-y-4">
              <h3 className={heading}>Pilih barang</h3>
              <ItemFilter key={pickerKey} initialItem={null} onSelect={item => void choose(item)} activeOnly />
              {availability && "loading" in availability ? <p role="status" className="text-sm">Memuat stok…</p> : null}
              {availability && "error" in availability ? <p role="alert" className="text-sm text-ws-danger">{availability.error}</p> : null}
              {availability && "ready" in availability ? <div className="space-y-3 rounded-lg border border-ws-divider p-4">
                <p className="break-words text-sm font-medium text-ws-strong">{availability.item.name}</p>
                <p className="text-sm tabular-nums">Siap dipinjam: <strong className="text-ws-strong">{availability.ready}</strong></p>
                {availability.frozen ? <p role="status" className="rounded-md border border-ws-warning/40 bg-ws-warning/10 px-2.5 py-1.5 text-xs font-semibold text-ws-warning">Sedang diaudit (Freeze). Server membatasi jumlah sesuai sisa cadangan.</p> : null}
                {availability.limit === 0 ? <p className="text-sm text-ws-warning">Tidak ada stok siap untuk barang ini.</p> : <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <label htmlFor="issue-draft-quantity" className="block text-sm font-medium text-ws-strong">Jumlah</label>
                    <input id="issue-draft-quantity" type="number" inputMode="numeric" min={1} max={availability.limit} value={draftQuantity} onChange={event => setDraftQuantity(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); addLine(); } }} className="mt-1 min-h-11 w-28 rounded-md border border-ws-divider bg-white px-3 text-sm tabular-nums" />
                  </div>
                  <button type="button" onClick={addLine} className="ws-button-secondary">Tambah ke daftar</button>
                </div>}
              </div> : !availability ? <p className="text-sm leading-6">Pilih jenis barang, lalu isi jumlah yang dipinjamkan.</p> : null}
            </section>
            <section aria-label="Daftar pinjaman" className="min-w-0 space-y-4 md:border-l md:border-ws-divider md:pl-6">
              <div className="flex items-baseline justify-between gap-3"><h3 className={heading}>Barang dipinjam</h3><span className="text-xs tabular-nums">{lines.length} jenis · {totalQuantity} buah</span></div>
              {lines.length === 0 ? <p className="text-sm">Belum ada barang dalam daftar.</p> : <ul className="space-y-3">{lines.map(line => <li key={line.id} className="flex items-center gap-3 rounded-lg bg-ws-inset p-3">
                <div className="min-w-0 flex-1"><p className="break-words text-sm font-medium text-ws-strong">{line.name}</p><p className="text-xs tabular-nums">Siap: {line.ready}</p></div>
                <label className="sr-only" htmlFor={"issue-qty-" + line.id}>Jumlah {line.name}</label>
                <input id={"issue-qty-" + line.id} type="number" inputMode="numeric" min={1} max={Math.min(MAX_QUANTITY, line.ready)} value={line.quantity} onChange={event => updateQuantity(line.id, event.target.value)} className="min-h-11 w-20 rounded-md border border-ws-divider bg-white px-2 text-sm tabular-nums" />
                <button type="button" aria-label={"Hapus " + line.name + " dari daftar"} onClick={() => setLines(previous => previous.filter(value => value.id !== line.id))} className="ws-button-secondary size-11 shrink-0 p-0"><WorkspaceControlIcon name="close" /></button>
              </li>)}</ul>}
              <div className="border-t border-ws-divider pt-4">
                <UnitPhotoField index={0} purpose="issue" error={validation.errors["issue-unit-photo-0"]} />
              </div>
              <div className="space-y-3 border-t border-ws-divider pt-5"><SignaturePad onChange={handleSignature} error={signatureError} disabled={locked} /><div><label htmlFor="issue-signer-name" className="block text-sm font-medium text-ws-strong">Nama penanda tangan <span className="font-normal">(opsional)</span></label><input id="issue-signer-name" value={signerName} onChange={event => setSignerName(event.target.value)} maxLength={100} autoComplete="off" className="mt-1 min-h-11 w-full rounded-md border border-ws-divider bg-white px-3 text-sm" /></div></div>
            </section>
          </fieldset>
        </div>
        <footer className="shrink-0 border-t border-ws-divider bg-ws-surface px-5 py-4 sm:px-7">
          {error ? <p role="alert" className="mb-3 text-sm leading-6 text-ws-danger">{error}</p> : null}
          {expired ? <a href="/login" target={uncertain ? "_blank" : undefined} rel="noopener noreferrer" className="ws-button-secondary mb-3">Masuk kembali{uncertain ? " (tab baru)" : ""}</a> : null}
          <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs tabular-nums">{totalQuantity} buah · Foto dan tanda tangan wajib</p><div className="flex gap-3"><button type="button" disabled={locked} onClick={() => setOpen(false)} className="ws-button-secondary">Batal</button><button type="submit" disabled={pending} className={primaryClass}>{pending ? "Menyimpan…" : uncertain ? "Periksa penyimpanan" : "Simpan pinjaman"}</button></div></div>
        </footer>
      </form>
    </dialog> : null}
  </>;
}
