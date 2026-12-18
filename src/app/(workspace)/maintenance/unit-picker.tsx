"use client";
import { useEffect, useState } from "react";
import { z } from "zod";
import { conditionLabels } from "@/lib/unit-state-labels";
import { unitDisplayName } from "@/lib/unit-display-name";
import { MaintenanceActionDialog } from "./workflow-dialog";

const unitSchema = z.object({
  id: z.uuid(), unitCode: z.string(), name: z.string().nullable(), serialNumber: z.string().nullable(),
  condition: z.enum(["GOOD", "MINOR_DAMAGE", "DAMAGED", "MISSING_PART"]),
  updatedAt: z.iso.datetime({ offset: true }), item: z.object({ id: z.uuid(), name: z.string() }),
});
const pageSchema = z.object({
  units: z.array(unitSchema).max(10),
  pagination: z.object({ page: z.number().int().min(1), pageSize: z.literal(10),
    total: z.number().int().nonnegative(), totalPages: z.number().int().nonnegative(), hasNextPage: z.boolean() }),
});
type Query = { q: string; page: number; revision: number };
type Result = { query: Query } & ({ data: z.infer<typeof pageSchema> } | { error: string; expired: boolean });
export function MaintenanceUnitPicker() {
  const [query, setQuery] = useState<Query>({ q: "", page: 1, revision: 0 });
  const [result, setResult] = useState<Result | null>(null);
  const [selected, setSelected] = useState<z.infer<typeof unitSchema> | null>(null);
  const current = result?.query === query ? result : null;
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: query.q, page: String(query.page), pageSize: "10" });
        const response = await fetch("/api/unit-maintenance/eligible-units?" + params, {
          cache: "no-store", credentials: "same-origin", signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setResult({ query, expired: response.status === 401, error: response.status === 401
            ? "Sesi berakhir. Masuk kembali untuk melihat unit." : "Daftar unit belum berhasil dimuat." });
          return;
        }
        const parsed = pageSchema.safeParse(await response.json());
        if (!parsed.success || parsed.data.pagination.page !== query.page ||
          parsed.data.pagination.totalPages !== Math.ceil(parsed.data.pagination.total / 10) ||
          parsed.data.pagination.hasNextPage !== (query.page * 10 < parsed.data.pagination.total)) {
          throw new Error("Invalid units response");
        }
        if (!controller.signal.aborted) setResult({ query, data: parsed.data });
      } catch { if (!controller.signal.aborted) setResult({ query, expired: false, error: "Daftar unit belum berhasil dimuat." }); }
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query]);
  return <section className="space-y-4 rounded-lg border border-ws-divider bg-ws-surface p-4 md:p-5">
    <div>
      <label htmlFor="maintenance-unit-search" className="block text-sm font-medium text-ws-strong">Cari unit untuk maintenance</label>
      <input id="maintenance-unit-search" type="search" maxLength={100} value={query.q}
        onChange={event => setQuery({ q: event.target.value, page: 1, revision: 0 })}
        placeholder="Nama barang, nomor seri, atau kode unit"
        className="mt-2 min-h-11 w-full rounded-md border border-ws-control bg-ws-inset px-3 text-sm text-ws-strong focus-visible:outline-2 focus-visible:outline-ws-primary" />
    </div>
    {selected ? <div className="space-y-3 rounded-md border border-ws-primary/25 bg-ws-primary/5 p-4">
      <p className="text-xs font-semibold text-ws-primary">Unit dipilih</p>
      <p className="break-words text-sm font-semibold text-ws-strong">{unitDisplayName(selected)}</p>
      <p className="break-words text-xs">{selected.item.name} · {selected.unitCode}</p>
      <MaintenanceActionDialog kind="HANDOVER" unit={{ ...selected, itemName: selected.item.name }} />
    </div> : null}
    {!current ? <p role="status" className="text-sm">Memuat unit…</p> : "error" in current ? <div className="space-y-3">
      <p role="alert" className="text-sm text-ws-danger">{current.error}</p>
      {current.expired ? <a href="/login" target="_blank" rel="noopener noreferrer" className="ws-button-secondary">Masuk kembali (tab baru)</a>
        : <button type="button" className="ws-button-secondary" onClick={() => setQuery(previous => ({ ...previous, revision: previous.revision + 1 }))}>Coba lagi</button>}
    </div> : <>
      <ul aria-label="Unit untuk maintenance" className="divide-y divide-ws-divider">
        {current.data.units.map(unit => <li key={unit.id}>
          <button type="button" aria-pressed={selected?.id === unit.id} onClick={() => setSelected(unit)}
            className={`flex min-h-14 w-full flex-wrap items-center justify-between gap-2 rounded-md px-3 py-3 text-left focus-visible:outline-2 focus-visible:outline-ws-primary ${
              selected?.id === unit.id
                ? "bg-ws-primary/5 ring-1 ring-inset ring-ws-primary/30"
                : "hover:bg-ws-inset"
            }`}>
            <span className="min-w-0"><span className="block break-words text-sm font-medium text-ws-strong">{unitDisplayName(unit)}</span>
              <span className="mt-1 block break-words text-xs">{unit.item.name} · {unit.unitCode}</span></span>
            <span className="text-xs">{conditionLabels[unit.condition]}</span>
          </button>
        </li>)}
      </ul>
      {!current.data.units.length ? <p className="text-sm">Tidak ada unit yang sesuai. Unit yang masih dipinjam, hilang, atau sedang di Engineering tidak dapat dipilih.</p> : null}
      <nav aria-label="Halaman unit maintenance" className="flex items-center justify-end gap-3">
        <button type="button" className="ws-button-secondary" disabled={query.page <= 1}
          onClick={() => setQuery(previous => ({ ...previous, page: previous.page - 1 }))}>Sebelumnya</button>
        <span className="text-xs tabular-nums">{query.page} / {Math.max(1, current.data.pagination.totalPages)}</span>
        <button type="button" className="ws-button-secondary" disabled={!current.data.pagination.hasNextPage || query.page >= 1000}
          onClick={() => setQuery(previous => ({ ...previous, page: previous.page + 1 }))}>Berikutnya</button>
      </nav>
    </>}
  </section>;
}
