"use client";

import { useCallback, useEffect, useRef, useState, type SubmitEvent } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { FieldError } from "@/components/field-error";
import { WorkspaceControlIcon } from "@/components/workspace-control-icon";
import { confirmedStockReturn, prepareStockReturnUpload, type StockReturnPayload } from "@/lib/stock-return-upload";
import { conditionLabels } from "@/lib/unit-state-labels";
import { useInventoryForm } from "@/lib/use-inventory-form";
import { SignaturePad } from "@/components/signature-pad";
import { UnitPhotoField } from "../inventory/unit-photo-field";

const primaryClass = "inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-ws-primary bg-ws-primary px-4 text-sm font-medium text-white transition-colors hover:border-ws-primary-hover hover:bg-ws-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary disabled:cursor-not-allowed disabled:opacity-60";
const fieldClass = "mt-1 min-h-11 w-full rounded-md border border-ws-divider bg-white px-3 text-sm";
const failureSchema = z.object({ error: z.string(), message: z.string().optional() });
const outstandingSchema = z.object({
  lines: z.array(z.object({
    id: z.uuid(),
    outstandingQuantity: z.number().int().positive(),
    item: z.object({ id: z.uuid(), name: z.string() }),
    borrowing: z.object({ id: z.uuid(), issuedAt: z.string() }),
  })),
  nextCursor: z.uuid().nullable(),
});
type Condition = StockReturnPayload["lines"][number]["condition"];
type Outstanding = z.infer<typeof outstandingSchema>["lines"][number];
type Draft = { quantity: string; condition: Condition; needsCare: boolean };
type Attempt = { payload: StockReturnPayload; photos: File[]; signature: Blob };
type Loaded = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; lines: Outstanding[]; nextCursor: string | null; loadingMore: boolean };

const timeFormat = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });

export function ReceiveStockReturnDialog({ visit, locations }: {
  visit: { id: string; primaryGuestName: string | null; roomNumber: string };
  locations: { id: string; name: string }[];
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const attempt = useRef<Attempt | null>(null);
  const submitting = useRef(false);
  const validation = useInventoryForm();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [reload, setReload] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [locationId, setLocationId] = useState("");
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(0);
  const [signature, setSignature] = useState<Blob | null>(null);
  const [signatureError, setSignatureError] = useState("");
  const [signerName, setSignerName] = useState("");
  const handleSignature = useCallback((png: Blob | null) => { setSignature(png); if (png) setSignatureError(""); }, []);
  const locked = pending || uncertain;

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

  async function fetchPage(cursor: string | null) {
    const query = cursor ? "?cursor=" + encodeURIComponent(cursor) : "";
    const response = await fetch("/api/guest-visits/" + visit.id + "/outstanding-stock" + query, { cache: "no-store", credentials: "same-origin" });
    if (response.status === 401) throw new Error("Sesi Anda berakhir. Masuk kembali.");
    if (response.status === 403) throw new Error("Anda tidak memiliki izin melihat sisa pinjaman.");
    if (!response.ok) throw new Error("Sisa pinjaman belum berhasil dimuat. Coba lagi.");
    return outstandingSchema.parse(await response.json());
  }

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetchPage(null).then(page => {
      if (active) setLoaded({ state: "ready", lines: page.lines, nextCursor: page.nextCursor, loadingMore: false });
    }).catch((failure: unknown) => {
      if (active) setLoaded({ state: "error", message: failure instanceof Error && !(failure instanceof z.ZodError) ? failure.message : "Sisa pinjaman belum berhasil dimuat. Coba lagi." });
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchPage only depends on visit.id
  }, [open, reload, visit.id]);

  async function loadMore() {
    if (loaded.state !== "ready" || !loaded.nextCursor || loaded.loadingMore) return;
    setLoaded({ ...loaded, loadingMore: true });
    try {
      const page = await fetchPage(loaded.nextCursor);
      setLoaded(previous => previous.state === "ready" ? { state: "ready", lines: [...previous.lines, ...page.lines], nextCursor: page.nextCursor, loadingMore: false } : previous);
    } catch {
      setLoaded(previous => previous.state === "ready" ? { ...previous, loadingMore: false } : previous);
      setError("Daftar berikutnya belum berhasil dimuat. Coba lagi.");
    }
  }

  function refetch() {
    setLoaded({ state: "loading" });
    setReload(value => value + 1);
  }

  function show() {
    setLoaded({ state: "loading" });
    attempt.current = null;
    setSignature(null);
    setSignatureError("");
    setSignerName("");
    setDrafts({});
    setLocationId("");
    setUncertain(false);
    setExpired(false);
    setError("");
    setSuccess(0);
    validation.reset();
    setOpen(true);
  }

  function update(id: string, patch: Partial<Draft>) {
    if (locked) return;
    setDrafts(previous => {
      const current = previous[id] ?? { quantity: "", condition: "GOOD" as Condition, needsCare: false };
      const next = { ...current, ...patch };
      if (next.condition !== "GOOD") next.needsCare = true;
      return { ...previous, [id]: next };
    });
    setError("");
    validation.reset();
  }

  const returning = loaded.state === "ready"
    ? loaded.lines.flatMap(line => {
      const draft = drafts[line.id];
      const quantity = Number(draft?.quantity ?? 0);
      return draft && quantity > 0 ? [{ line, draft, quantity }] : [];
    })
    : [];
  const needsPhoto = returning.some(({ draft }) => draft.condition !== "GOOD");
  const totalReturning = returning.reduce((sum, row) => sum + row.quantity, 0);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    if (!attempt.current) {
      if (loaded.state !== "ready") return;
      const invalid = loaded.lines.find(line => {
        const raw = drafts[line.id]?.quantity;
        if (raw === undefined || raw === "") return false;
        const quantity = Number(raw);
        return !Number.isInteger(quantity) || quantity < 0 || quantity > line.outstandingQuantity;
      });
      if (invalid) { setError("Jumlah " + invalid.item.name + " harus 0 sampai " + invalid.outstandingQuantity + "."); return; }
      if (returning.length === 0) { setError("Isi jumlah yang dikembalikan untuk minimal satu barang."); return; }
      if (!signature) { setSignatureError("Tanda tangan tamu wajib diisi."); return; }
      if (!validation.validate(event.currentTarget)) return;
      const values = new FormData(event.currentTarget);
      attempt.current = {
        payload: {
          requestId: crypto.randomUUID(),
          guestVisitId: visit.id,
          defaultLocationId: locationId,
          ...(signerName.trim() ? { signerName: signerName.trim() } : {}),
          lines: returning.map(({ line, draft, quantity }) => ({
            borrowingLineId: line.id,
            quantity,
            condition: draft.condition,
            needsCare: draft.needsCare || draft.condition !== "GOOD",
          })),
        },
        photos: values.getAll("photo-0").filter((file): file is File => file instanceof File && file.size > 0),
        signature,
      };
    }
    const current = attempt.current;
    submitting.current = true;
    setPending(true);
    setError("");
    setExpired(false);
    try {
      let upload: Awaited<ReturnType<typeof prepareStockReturnUpload>>;
      try { upload = await prepareStockReturnUpload(current.payload, current.photos, current.signature); }
      catch (failure) {
        if (!uncertain) attempt.current = null;
        setError(failure instanceof Error ? failure.message : "Unggahan belum dapat disiapkan.");
        return;
      }
      const response = await fetch("/api/stock-returns", { method: "POST", headers: { "Content-Type": upload.contentType }, body: upload.body });
      const body: unknown = await response.json().catch(() => null);
      if (response.status === 200 || response.status === 201) {
        if (!confirmedStockReturn(body, current.payload)) throw new Error("Unconfirmed return");
        attempt.current = null;
        setUncertain(false);
        setSuccess(current.payload.lines.reduce((sum, line) => sum + line.quantity, 0));
        setOpen(false);
        router.refresh();
        return;
      }
      const failure = failureSchema.safeParse(body);
      if (!failure.success || response.status >= 500) throw new Error("Unconfirmed return save");
      const code = failure.data.error;
      if (code === "REQUEST_CONFLICT") {
        setUncertain(true);
        setError("ID pengembalian sudah digunakan. Hubungi pengelola untuk memeriksa hasil penyimpanan.");
        return;
      }
      const definitive = ["QUANTITY_UNAVAILABLE", "VISIT_NOT_FOUND", "LOCATION_UNAVAILABLE"];
      const known = [...definitive, "INVALID_INPUT", "INVALID_PHOTO", "PHOTOS_REQUIRED", "PAYLOAD_TOO_LARGE"].includes(code) || response.status === 401 || response.status === 403;
      if (response.status >= 400 && response.status < 500 && known) {
        if (!uncertain || definitive.includes(code)) { attempt.current = null; setUncertain(false); }
        if (code === "QUANTITY_UNAVAILABLE") { setDrafts({}); refetch(); }
        if (code === "LOCATION_UNAVAILABLE") { setLocationId(""); router.refresh(); }
        if (code === "VISIT_NOT_FOUND") router.refresh();
        setExpired(response.status === 401);
        setError(response.status === 401 ? "Sesi Anda berakhir. Masuk kembali untuk melanjutkan."
          : response.status === 403 ? "Anda tidak memiliki izin menerima pengembalian."
            : failure.data.message ?? "Periksa kembali jumlah, kondisi, dan foto.");
        return;
      }
      throw new Error("Unconfirmed return rejection");
    } catch {
      setUncertain(true);
      setError("Hasil penyimpanan belum dapat dipastikan. Jangan tutup halaman. Periksa penyimpanan lagi dengan data dan foto yang sama.");
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  const heading = "text-xs leading-4 font-semibold tracking-wide text-ws-strong uppercase";
  return <div>
    <button type="button" className="ws-button-secondary" onClick={show}>Terima pengembalian</button>
    {success > 0 ? <p role="status" className="mt-2 text-sm text-ws-success">{success} barang berhasil diterima kembali.</p> : null}
    {open ? <dialog ref={dialog} aria-labelledby="receive-stock-return-heading" className="fixed inset-0 m-auto h-[calc(100svh-2rem)] max-h-[860px] w-[calc(100%-2rem)] max-w-[720px] flex-col overflow-clip rounded-lg bg-ws-surface p-0 text-ws-text backdrop:bg-black/40 open:flex" onCancel={event => { event.preventDefault(); if (!locked) setOpen(false); }}>
      <form noValidate onSubmit={submit} onInput={validation.onInput} className="flex min-h-0 flex-1 flex-col">
        <header className="shrink-0 border-b border-ws-divider px-5 py-4 sm:px-7">
          <div className="flex items-center justify-between gap-3"><h2 id="receive-stock-return-heading" className="text-sm">Terima pengembalian</h2><button type="button" aria-label="Tutup pengembalian" disabled={locked} onClick={() => setOpen(false)} className="ws-button-secondary size-11 shrink-0 border-transparent bg-transparent p-0 disabled:opacity-50"><WorkspaceControlIcon name="close" /></button></div>
          <div className="mt-3 rounded-lg bg-ws-inset p-4"><p className="text-xs leading-4 font-semibold tracking-wide text-ws-text uppercase">Tamu pengembali</p><p className="mt-1 break-words text-lg font-semibold text-ws-strong">{visit.primaryGuestName ?? "Kamar " + visit.roomNumber}</p><p className="mt-1 text-sm tabular-nums">Kamar {visit.roomNumber}</p></div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-7">
          <fieldset disabled={locked} className="min-w-0 space-y-5 disabled:opacity-70">
            <legend className="sr-only">Isi jumlah dan kondisi barang yang dikembalikan</legend>
            <div>
              <label htmlFor="stock-return-location" className="block text-sm font-medium text-ws-strong">Lokasi penerimaan <span aria-hidden="true">*</span></label>
              <select id="stock-return-location" required value={locationId} onChange={event => setLocationId(event.target.value)} aria-invalid={Boolean(validation.errors["stock-return-location"])} aria-describedby="stock-return-location-error" data-required-message="Pilih lokasi penerimaan." className={fieldClass}>
                <option value="">Pilih lokasi</option>
                {locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
              </select>
              <FieldError id="stock-return-location-error" message={validation.errors["stock-return-location"]} />
              {locations.length === 0 ? <p role="alert" className="mt-2 text-sm text-ws-danger">Belum ada lokasi penerimaan aktif. Hubungi pengelola lokasi.</p> : null}
            </div>
            <div className="border-t border-ws-divider pt-5">
              <div className="mb-3 flex items-baseline justify-between gap-3"><h3 className={heading}>Barang yang masih dipinjam</h3><span className="text-xs tabular-nums">{totalReturning} buah dikembalikan</span></div>
              {loaded.state === "loading" ? <p role="status" className="text-sm">Memuat sisa pinjaman…</p> : null}
              {loaded.state === "error" ? <div className="space-y-3"><p role="alert" className="text-sm text-ws-danger">{loaded.message}</p><button type="button" className="ws-button-secondary" onClick={() => refetch()}>Coba lagi</button></div> : null}
              {loaded.state === "ready" && loaded.lines.length === 0 ? <p className="text-sm">Tidak ada barang yang masih dipinjam.</p> : null}
              {loaded.state === "ready" ? <ul className="space-y-3">{loaded.lines.map((line, index) => {
                const draft = drafts[line.id] ?? { quantity: "", condition: "GOOD" as Condition, needsCare: false };
                const active = Number(draft.quantity) > 0;
                return <li key={line.id} className="rounded-lg border border-ws-divider p-4">
                  <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="break-words text-sm font-medium text-ws-strong">{line.item.name}</p><p className="mt-1 text-xs tabular-nums">Dipinjam {timeFormat.format(new Date(line.borrowing.issuedAt))} WIB · Sisa {line.outstandingQuantity}</p></div></div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-[7rem_1fr]">
                    <div><label htmlFor={"stock-return-qty-" + index} className="block text-sm font-medium text-ws-strong">Jumlah kembali</label><input id={"stock-return-qty-" + index} type="number" inputMode="numeric" min={0} max={line.outstandingQuantity} placeholder="0" value={draft.quantity} onChange={event => update(line.id, { quantity: event.target.value })} className={fieldClass + " tabular-nums"} /></div>
                    {active ? <div><label htmlFor={"stock-return-condition-" + index} className="block text-sm font-medium text-ws-strong">Kondisi diterima</label><select id={"stock-return-condition-" + index} value={draft.condition} onChange={event => update(line.id, { condition: event.target.value as Condition })} className={fieldClass}>{(Object.keys(conditionLabels) as Condition[]).map(value => <option key={value} value={value}>{conditionLabels[value]}</option>)}</select></div> : null}
                  </div>
                  {active ? <div className="mt-3"><label className="flex min-h-11 items-center gap-3 text-sm text-ws-strong"><input type="checkbox" checked={draft.needsCare || draft.condition !== "GOOD"} disabled={draft.condition !== "GOOD"} onChange={event => update(line.id, { needsCare: event.target.checked })} className="size-5 accent-ws-primary" />Perlu maintenance</label><p className="text-xs leading-5">{draft.condition !== "GOOD" ? "Kondisi selain baik otomatis masuk maintenance, bukan stok siap." : "Jika dicentang, barang masuk maintenance dan tidak langsung menjadi stok siap."}</p></div> : null}
                </li>;
              })}</ul> : null}
              {loaded.state === "ready" && loaded.nextCursor ? <button type="button" className="ws-button-secondary mt-3" disabled={loaded.loadingMore} onClick={() => void loadMore()}>{loaded.loadingMore ? "Memuat…" : "Muat lebih banyak"}</button> : null}
            </div>
            {returning.length > 0 ? <div className="border-t border-ws-divider pt-5"><UnitPhotoField index={0} purpose="return" required={needsPhoto} error={validation.errors["return-unit-photo-0"]} /></div> : null}
            {returning.length > 0 ? <div className="space-y-3 border-t border-ws-divider pt-5"><SignaturePad onChange={handleSignature} error={signatureError} disabled={locked} /><div><label htmlFor="return-signer-name" className="block text-sm font-medium text-ws-strong">Nama penanda tangan <span className="font-normal">(opsional)</span></label><input id="return-signer-name" value={signerName} onChange={event => setSignerName(event.target.value)} maxLength={100} autoComplete="off" className="mt-1 min-h-11 w-full rounded-md border border-ws-divider bg-white px-3 text-sm" /></div></div> : null}
          </fieldset>
        </div>
        <footer className="shrink-0 border-t border-ws-divider px-5 py-4 sm:px-7">
          {error ? <p role="alert" className="mb-3 text-sm leading-6 text-ws-danger">{error}</p> : null}
          {expired ? <a href="/login" target={uncertain ? "_blank" : undefined} rel="noopener noreferrer" className="ws-button-secondary mb-3">Masuk kembali{uncertain ? " (tab baru)" : ""}</a> : null}
          <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs tabular-nums">{totalReturning} buah akan diterima</p><div className="flex max-w-full flex-wrap justify-end gap-3"><button type="button" disabled={locked} className="ws-button-secondary" onClick={() => setOpen(false)}>Batal</button><button type="submit" disabled={pending || loaded.state !== "ready"} className={primaryClass}>{pending ? "Menyimpan…" : uncertain ? "Periksa penyimpanan" : "Simpan pengembalian"}</button></div></div>
        </footer>
      </form>
    </dialog> : null}
  </div>;
}
