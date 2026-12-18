"use client";

import { useEffect, useId, useRef, useState, type SubmitEvent } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { FieldError } from "@/components/field-error";
import {
  confirmedLossDecision,
  confirmedLossReport,
  type LossDecisionPayload,
  type LossReportPayload,
} from "@/lib/borrowing-loss-report";
import { useInventoryForm } from "@/lib/use-inventory-form";

const failureSchema = z.object({
  error: z.string(),
  message: z.string().optional(),
});
const rejectionStatuses: Record<string, number> = {
  INVALID_INPUT: 400,
  PAYLOAD_TOO_LARGE: 413,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  FORBIDDEN_ORIGIN: 403,
  UNSUPPORTED_MEDIA_TYPE: 415,
  LINE_NOT_FOUND: 404,
  LINE_NOT_OUTSTANDING: 409,
  UNIT_STATE_CONFLICT: 409,
  PENDING_REPORT_EXISTS: 409,
  REQUEST_CONFLICT: 409,
  REPORT_NOT_FOUND: 404,
  REPORT_NOT_PENDING: 409,
};
const reportLabels = {
  PENDING: "Menunggu keputusan Supervisor",
  APPROVED: "Disetujui",
  REJECTED: "Ditolak",
  CANCELLED: "Dibatalkan",
} as const;
const primaryClass =
  "inline-flex min-h-11 items-center justify-center rounded-md border border-ws-primary bg-ws-primary px-4 text-sm font-medium tracking-[0.01em] text-white hover:bg-ws-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary disabled:cursor-not-allowed disabled:opacity-60";

type Props = {
  visit: { id: string; primaryGuestName: string | null; roomNumber: string };
  line: { id: string; displayName: string; itemName: string; unitCode: string };
  review?: { id: string; notes: string };
};

export function ReportBorrowingLossDialog({ visit, line, review }: Props) {
  const router = useRouter();
  const id = useId();
  const validation = useInventoryForm();
  const dialog = useRef<HTMLDialogElement>(null);
  const notesInput = useRef<HTMLTextAreaElement>(null);
  const successClose = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const attempt = useRef<LossReportPayload | LossDecisionPayload | null>(null);
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [decision, setDecision] = useState<"" | "APPROVE" | "REJECT">("");
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const locked = pending || uncertain;

  useEffect(() => {
    if (!open || !dialog.current) return;
    const element = dialog.current;
    const previousOverflow = document.body.style.overflow;
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    element.showModal();
    document.body.style.overflow = "hidden";
    notesInput.current?.focus({ preventScroll: true });
    return () => {
      element.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected)
        previousFocus.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (saved) successClose.current?.focus({ preventScroll: true });
  }, [saved]);

  useEffect(() => {
    if (!locked) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [locked]);

  function begin() {
    attempt.current = null;
    setNotes("");
    setDecision("");
    setError("");
    setSaved("");
    setExpired(false);
    setUncertain(false);
    validation.reset();
    setOpen(true);
  }

  function close() {
    if (inFlight.current || uncertain) return;
    setOpen(false);
    if (saved) router.refresh();
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || saved) return;
    if (!attempt.current) {
      if (!validation.validate(event.currentTarget)) return;
      if (review) {
        if (!decision) return;
        attempt.current = {
          requestId: crypto.randomUUID(),
          decision,
          notes: notes.trim(),
        };
      } else if (!notes.trim()) {
        setError("Catatan kejadian wajib diisi.");
        notesInput.current?.focus({ preventScroll: true });
        return;
      } else {
        attempt.current = {
          requestId: crypto.randomUUID(),
          guestVisitId: visit.id,
          borrowingLineId: line.id,
          notes: notes.trim(),
        };
      }
    }

    const payload = attempt.current;
    const wasUncertain = uncertain;
    inFlight.current = true;
    setPending(true);
    setError("");
    setExpired(false);
    try {
      const response = await fetch(
        review
          ? `/api/borrowing-loss-reports/${encodeURIComponent(review.id)}/decision`
          : "/api/borrowing-loss-reports",
        {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const body: unknown = await response.json().catch(() => null);
      if (response.status === 200 || (!review && response.status === 201)) {
        const confirmed =
          "decision" in payload
            ? review
              ? confirmedLossDecision(body, {
                  reportId: review.id,
                  borrowingLineId: line.id,
                  guestVisitId: visit.id,
                  payload,
                })
              : null
            : confirmedLossReport(body, payload);
        if (!confirmed) throw new Error("Unconfirmed loss report");
        attempt.current = null;
        setUncertain(false);
        setSaved(reportLabels[confirmed.report.status]);
        return;
      }

      const failure = failureSchema.safeParse(body);
      if (
        !failure.success ||
        rejectionStatuses[failure.data.error] !== response.status
      )
        throw new Error("Unconfirmed loss report save");
      setExpired(response.status === 401);
      if (wasUncertain) {
        setError(
          "Penyimpanan sebelumnya belum dapat dipastikan. Data tetap dikunci. " +
            (response.status === 401
              ? "Masuk kembali, lalu periksa penyimpanan."
              : "Periksa penyimpanan kembali setelah kendala teratasi."),
        );
        return;
      }

      attempt.current = null;
      setError(
        response.status === 401
          ? "Sesi Anda berakhir. Masuk kembali untuk melanjutkan."
          : response.status === 403
            ? "Pengajuan tidak diizinkan. Periksa akun dan akses Anda."
            : (failure.data.message ?? "Laporan belum dapat disimpan."),
      );
    } catch {
      setUncertain(true);
      setError(
        "Hasil penyimpanan belum dapat dipastikan. Tetap di halaman ini dan periksa penyimpanan kembali.",
      );
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={begin}
        className="ws-button-secondary"
      >
        {review ? "Tinjau laporan" : "Laporkan kehilangan"}
      </button>
      {open ? (
        <dialog
          ref={dialog}
          aria-labelledby={`${id}-title`}
          onCancel={(event) => {
            event.preventDefault();
            close();
          }}
          className="fixed inset-0 m-auto max-h-[calc(100svh-2rem)] w-[calc(100%-2rem)] max-w-xl flex-col overflow-hidden rounded-lg bg-ws-surface p-0 text-ws-text backdrop:bg-black/40 open:flex"
        >
          <header className="shrink-0 border-b border-ws-divider px-5 py-4 sm:px-7">
            <div className="flex items-center justify-between gap-3">
              <h2
                id={`${id}-title`}
                className="font-heading text-lg font-semibold text-ws-strong"
              >
                {review ? "Tinjau laporan kehilangan" : "Laporan kehilangan"}
              </h2>
              <button
                type="button"
                disabled={locked}
                onClick={close}
                className="ws-button-secondary shrink-0"
              >
                Tutup
              </button>
            </div>
            <div className="mt-3 border-t border-ws-divider pt-3">
              <p className="break-words text-sm font-semibold text-ws-strong">
                {line.displayName}
              </p>
              <p className="mt-1 break-words text-xs">
                {line.itemName} · {line.unitCode}
              </p>
              <p className="mt-2 break-words text-xs">
                {visit.primaryGuestName ? `${visit.primaryGuestName} · ` : ""}Kamar {visit.roomNumber}
              </p>
            </div>
          </header>

          {saved ? (
            <>
              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7">
                <p role="status" className="text-sm text-ws-success">
                  {review
                    ? "Keputusan laporan kehilangan berhasil dicatat."
                    : "Laporan kehilangan berhasil dicatat."}
                </p>
                <p className="mt-2 text-sm">{saved}</p>
              </div>
              <footer className="flex shrink-0 justify-end border-t border-ws-divider px-5 py-4 sm:px-7">
                <button
                  ref={successClose}
                  type="button"
                  onClick={close}
                  className={primaryClass}
                >
                  Kembali ke riwayat
                </button>
              </footer>
            </>
          ) : (
            <form
              noValidate
              aria-busy={pending}
              onSubmit={submit}
              onInput={validation.onInput}
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5 sm:px-7">
                {review ? (
                  <>
                    <div>
                      <h3 className="text-sm font-medium text-ws-strong">
                        Catatan kejadian
                      </h3>
                      <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6">
                        {review.notes}
                      </p>
                    </div>
                    <div>
                      <label
                        htmlFor={`${id}-decision`}
                        className="text-sm font-medium text-ws-strong"
                      >
                        Keputusan <span aria-hidden="true">*</span>
                      </label>
                      <select
                        id={`${id}-decision`}
                        name="decision"
                        required
                        value={decision}
                        disabled={locked}
                        onChange={(event) => {
                          const value = event.target.value;
                          if (
                            value === "" ||
                            value === "APPROVE" ||
                            value === "REJECT"
                          )
                            setDecision(value);
                          setError("");
                        }}
                        aria-invalid={Boolean(
                          validation.errors[`${id}-decision`],
                        )}
                        aria-describedby={`${id}-decision-help ${validation.errors[`${id}-decision`] ? `${id}-decision-error` : ""}`}
                        className="mt-2 min-h-11 w-full rounded-md border border-ws-control bg-ws-inset px-3 text-sm text-ws-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary disabled:opacity-60"
                      >
                        <option value="">Pilih keputusan</option>
                        <option value="APPROVE">Setujui laporan</option>
                        <option value="REJECT">Tolak laporan</option>
                      </select>
                      <FieldError
                        id={`${id}-decision-error`}
                        message={validation.errors[`${id}-decision`]}
                      />
                      <p
                        id={`${id}-decision-help`}
                        className="mt-2 text-sm leading-6"
                      >
                        {decision === "APPROVE"
                          ? "Unit akan dicatat hilang. Kewajiban pengembalian tamu tetap terbuka sampai diselesaikan."
                          : decision === "REJECT"
                            ? "Laporan akan ditolak. Pinjaman tetap tercatat sesuai keadaan terakhir."
                            : "Tinjau catatan kejadian sebelum memilih keputusan."}
                      </p>
                    </div>
                  </>
                ) : (
                  <p className="text-sm leading-6">
                    Catat kejadian untuk ditinjau Supervisor. Pinjaman tetap
                    tercatat sampai pengembalian atau penyelesaiannya
                    dikonfirmasi.
                  </p>
                )}
                <div>
                  <label
                    htmlFor={`${id}-notes`}
                    className="text-sm font-medium text-ws-strong"
                  >
                    {review ? (
                      "Catatan keputusan (opsional)"
                    ) : (
                      <>
                        Catatan kejadian <span aria-hidden="true">*</span>
                      </>
                    )}
                  </label>
                  <textarea
                    ref={notesInput}
                    id={`${id}-notes`}
                    name="notes"
                    required={!review}
                    maxLength={2000}
                    rows={5}
                    value={notes}
                    disabled={locked}
                    onChange={(event) => {
                      setNotes(event.target.value);
                      setError("");
                    }}
                    aria-invalid={Boolean(validation.errors[`${id}-notes`])}
                    aria-describedby={`${id}-help ${validation.errors[`${id}-notes`] ? `${id}-error` : ""}`}
                    className="mt-2 w-full min-w-0 resize-none rounded-md border border-ws-control bg-ws-inset px-3 py-3 text-sm text-ws-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary disabled:opacity-60"
                  />
                  <p id={`${id}-help`} className="mt-2 text-xs leading-5">
                    {review
                      ? "Tambahkan pertimbangan keputusan bila diperlukan. Maksimal 2.000 karakter."
                      : "Jelaskan kejadian dan pemeriksaan yang sudah dilakukan. Maksimal 2.000 karakter."}
                  </p>
                  <FieldError
                    id={`${id}-error`}
                    message={validation.errors[`${id}-notes`]}
                  />
                </div>
                {error ? (
                  <p role="alert" className="text-sm leading-6 text-ws-danger">
                    {error}
                  </p>
                ) : null}
                {expired ? (
                  <a
                    href="/login"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ws-button-secondary"
                  >
                    Masuk kembali (tab baru)
                  </a>
                ) : null}
              </div>
              <footer className="flex shrink-0 flex-wrap justify-end gap-3 border-t border-ws-divider px-5 py-4 sm:px-7">
                <button
                  type="button"
                  disabled={locked}
                  onClick={close}
                  className="ws-button-secondary"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={pending}
                  className={primaryClass}
                >
                  {pending
                    ? "Menyimpan…"
                    : uncertain
                      ? "Periksa penyimpanan"
                      : review
                        ? "Simpan keputusan"
                        : "Kirim laporan"}
                </button>
              </footer>
            </form>
          )}
        </dialog>
      ) : null}
    </>
  );
}
