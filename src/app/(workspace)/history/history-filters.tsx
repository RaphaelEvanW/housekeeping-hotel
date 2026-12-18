"use client";

import { useState } from "react";
import { LiveFilterClear, LiveFilterForm, useLiveFilterForm } from "@/components/live-filters";
import { WorkspaceFilterDropdown, closeFilterDropdown, filterOptionClass } from "@/components/workspace-filter-dropdown";
import { historyActivityOptions, type HistoryActivity, type HistoryFilters } from "@/lib/global-history-view";

const inputClass = "mt-2 min-h-11 w-full rounded-md border border-ws-control bg-ws-inset px-3 text-sm text-ws-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary";
const historyDefaults = { activity: "ALL" };

function ActivityDropdown({ initial }: { initial: HistoryActivity }) {
  const live = useLiveFilterForm();
  const [activity, setActivity] = useState<HistoryActivity>(initial);
  const selected = historyActivityOptions.find(option => option.value === activity) ?? historyActivityOptions[0];
  return <>
    <input type="hidden" name="activity" value={activity} />
    <WorkspaceFilterDropdown id="history-activity" label="Aktivitas" value={selected.label} className="flex-1 basis-52">
      <ul aria-label="Pilihan aktivitas" className="max-h-52 overflow-y-auto overscroll-contain">
        {historyActivityOptions.map(option => <li key={option.value}><button type="button" aria-pressed={option.value === activity}
          className={`${filterOptionClass} ${option.value === activity ? "bg-ws-inset font-medium text-ws-primary" : "text-ws-strong"}`}
          onClick={event => { setActivity(option.value); closeFilterDropdown(event); live?.apply({ activity: option.value }); }}>{option.label}</button></li>)}
      </ul>
    </WorkspaceFilterDropdown>
  </>;
}

export function GlobalHistoryFilters({ initial }: { initial: HistoryFilters }) {
  // A date error belongs to the filters it was raised for; once the applied filters change (e.g. "Hapus filter") it goes away.
  const signature = JSON.stringify(initial);
  const [raised, setRaised] = useState<{ message: string; signature: string } | null>(null);
  const dateError = raised?.signature === signature ? raised.message : null;
  const setDateError = (message: string | null) => setRaised(message ? { message, signature } : null);
  const applied = Boolean(initial.q || initial.from || initial.to || initial.activity !== "ALL");
  function validate(form: HTMLFormElement) {
    const from = form.elements.namedItem("from");
    const to = form.elements.namedItem("to");
    if (!(from instanceof HTMLInputElement) || !(to instanceof HTMLInputElement)) return false;
    if (!from.validity.valid || !to.validity.valid) {
      setDateError("Lengkapi tanggal dengan benar.");
      return false;
    }
    if (from.value && to.value && from.value > to.value) {
      setDateError("Tanggal akhir harus sama atau sesudah tanggal awal.");
      return false;
    }
    setDateError(null);
    return true;
  }
  return <LiveFilterForm validate={validate} defaults={historyDefaults} className="space-y-3">
    <div className="flex flex-wrap items-end gap-3">
      <div className="min-w-0 flex-1 basis-64">
        <label htmlFor="history-q" className="block text-xs font-medium">Cari barang</label>
        <input id="history-q" name="q" type="search" maxLength={100} defaultValue={initial.q} placeholder="Nama barang, nomor seri, atau kode unit" className={inputClass} />
      </div>
      <ActivityDropdown initial={initial.activity} />
      {(["from", "to"] as const).map(name => <div key={name} className="min-w-0 flex-1 basis-[calc(50%-0.375rem)] sm:basis-40">
        <label htmlFor={`history-${name}`} className="block text-xs font-medium">{name === "from" ? "Tanggal awal" : "Tanggal akhir"}</label>
        <input id={`history-${name}`} name={name} type="date" defaultValue={initial[name]} aria-invalid={dateError ? true : undefined}
          aria-describedby={dateError ? "history-date-error" : undefined} onChange={() => setDateError(null)} className={inputClass} />
      </div>)}
      {applied ? <LiveFilterClear /> : null}
    </div>
    {dateError ? <p id="history-date-error" role="alert" className="text-sm text-ws-danger">{dateError}</p> : null}
  </LiveFilterForm>;
}
