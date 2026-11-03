"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { WorkspaceControlIcon } from "@/components/workspace-control-icon";
import { WorkspaceFilterDropdown, closeFilterDropdown, filterOptionClass } from "@/components/workspace-filter-dropdown";
import { historyActivityOptions, type HistoryActivity, type HistoryFilters } from "@/lib/global-history-view";

const inputClass = "mt-2 min-h-11 w-full rounded-md border border-ws-control bg-ws-inset px-3 text-sm text-ws-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary";
export function GlobalHistoryFilters({ initial }: { initial: HistoryFilters }) {
  const [activity, setActivity] = useState<HistoryActivity>(initial.activity);
  const [dateError, setDateError] = useState<string | null>(null);
  const selected = historyActivityOptions.find(option => option.value === activity) ?? historyActivityOptions[0];
  const applied = Boolean(initial.q || initial.from || initial.to || initial.activity !== "ALL");
  function submit(event: FormEvent<HTMLFormElement>) {
    const from = event.currentTarget.elements.namedItem("from");
    const to = event.currentTarget.elements.namedItem("to");
    if (!(from instanceof HTMLInputElement) || !(to instanceof HTMLInputElement)) { event.preventDefault(); return; }
    if (!from.validity.valid || !to.validity.valid) {
      event.preventDefault(); setDateError("Lengkapi tanggal dengan benar.");
      (!from.validity.valid ? from : to).focus(); return;
    }
    if (from.value && to.value && from.value > to.value) {
      event.preventDefault(); setDateError("Tanggal akhir harus sama atau sesudah tanggal awal."); to.focus(); return;
    }
    setDateError(null);
  }
  return <form action="/history" method="get" noValidate onSubmit={submit} className="space-y-3">
    <div className="flex flex-wrap items-end gap-3">
      <div className="min-w-0 flex-1 basis-64">
        <label htmlFor="history-q" className="block text-xs font-medium">Cari barang</label>
        <input id="history-q" name="q" type="search" maxLength={100} defaultValue={initial.q} placeholder="Nama barang, nomor seri, atau kode unit" className={inputClass} />
      </div>
      <input type="hidden" name="activity" value={activity} />
      <WorkspaceFilterDropdown id="history-activity" label="Aktivitas" value={selected.label} className="flex-1 basis-52">
        <ul aria-label="Pilihan aktivitas" className="max-h-52 overflow-y-auto overscroll-contain">
          {historyActivityOptions.map(option => <li key={option.value}><button type="button" aria-pressed={option.value === activity}
            className={`${filterOptionClass} ${option.value === activity ? "bg-ws-inset font-medium text-ws-primary" : "text-ws-strong"}`}
            onClick={event => { setActivity(option.value); closeFilterDropdown(event); }}>{option.label}</button></li>)}
        </ul>
      </WorkspaceFilterDropdown>
      {(["from", "to"] as const).map(name => <div key={name} className="min-w-0 flex-1 basis-[calc(50%-0.375rem)] sm:basis-40">
        <label htmlFor={`history-${name}`} className="block text-xs font-medium">{name === "from" ? "Tanggal awal" : "Tanggal akhir"}</label>
        <input id={`history-${name}`} name={name} type="date" defaultValue={initial[name]} aria-invalid={dateError ? true : undefined}
          aria-describedby={dateError ? "history-date-error" : undefined} onChange={() => setDateError(null)} className={inputClass} />
      </div>)}
      <button type="submit" className="ws-button-gold">Terapkan</button>
      {applied ? (
        <Link href="/history" aria-label="Hapus filter" title="Hapus filter"
          className="ws-button-secondary size-11 shrink-0 p-0">
          <WorkspaceControlIcon name="close" />
        </Link>
      ) : null}
    </div>
    {dateError ? <p id="history-date-error" role="alert" className="text-sm text-ws-danger">{dateError}</p> : null}
  </form>;
}
