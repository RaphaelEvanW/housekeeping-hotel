"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { parseUnitRegistrationPhotos } from "@/lib/item-unit-history-view";
import { UnitHistoryPhoto } from "./unit-history-photo";

type PhotoState =
  | { status: "loading" }
  | { status: "ready"; photos: { id: string; url: string }[] }
  | { status: "error"; httpStatus?: number };

export function UnitRegistrationPhotos({ unitId }: { unitId: string }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<PhotoState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const response = await fetch(
          `/api/item-units/${encodeURIComponent(unitId)}`,
          { cache: "no-store", signal: controller.signal },
        );
        if (controller.signal.aborted) return;

        if (!response.ok) {
          setState({ status: "error", httpStatus: response.status });
          return;
        }

        const photos = parseUnitRegistrationPhotos(await response.json(), unitId);
        if (controller.signal.aborted) return;

        setState(photos ? { status: "ready", photos } : { status: "error" });
      } catch {
        if (!controller.signal.aborted) setState({ status: "error" });
      }
    }

    void load();
    return () => controller.abort();
  }, [attempt, unitId]);

  function retry() {
    setState({ status: "loading" });
    setAttempt(value => value + 1);
  }

  return (
    <section aria-label="Foto unit" className="mb-5 space-y-3">
      <h3 className="text-sm font-medium text-ws-strong">Foto barang</h3>

      {state.status === "loading" ? (
        <p role="status" className="text-xs">Memuat foto barang…</p>
      ) : state.status === "ready" ? (
        state.photos.length ? (
          <ul className="flex flex-wrap gap-3">
            {state.photos.map((photo, index) => (
              <UnitHistoryPhoto
                key={photo.id}
                url={photo.url}
                label={`Foto pendaftaran ${index + 1}`}
                size={index === 0 ? "preview" : "thumbnail"}
              />
            ))}
          </ul>
        ) : (
          <p className="text-xs">Belum ada foto pendaftaran unit.</p>
        )
      ) : (
        <div className="space-y-2">
          <p role="alert" className="text-xs text-ws-danger">
            {state.httpStatus === 401 ? "Sesi Anda berakhir."
              : state.httpStatus === 403 ? "Anda tidak memiliki izin melihat foto unit."
              : state.httpStatus === 404 ? "Unit tidak ditemukan. Muat ulang daftar barang."
              : "Foto barang belum berhasil dimuat."}
          </p>
          {state.httpStatus === 401 ? (
            <Link href="/login" className="ws-button-secondary">Masuk kembali</Link>
          ) : state.httpStatus !== 403 && state.httpStatus !== 404 ? (
            <button type="button" className="ws-button-secondary" onClick={retry}>
              Muat ulang foto
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
}
