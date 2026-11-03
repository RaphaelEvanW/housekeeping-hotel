"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useSyncExternalStore, type FormEvent } from "react";

type Target = {
  id: string;
  updatedAt: string;
  isActive: boolean;
  roles: string[];
};

type Props =
  | { mode: "create" }
  | { mode: "access" | "password"; account: Target };

type Phase = "edit" | "sending" | "retry" | "refresh" | "login" | "saved";

const subscribe = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

const fieldClass =
  "mt-1 block min-h-11 w-full rounded-md border border-ws-control bg-ws-inset px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-ws-primary";

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export function AccountForm(props: Props) {
  const router = useRouter();
  const hydrated = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
  const bodyRef = useRef<string | null>(null);
  const sending = useRef(false);
  const [phase, setPhase] = useState<Phase>("edit");
  const [message, setMessage] = useState("");

  const account = props.mode === "create" ? null : props.account;
  const title = props.mode === "create" ? "Buat akun"
    : props.mode === "access" ? "Ubah akses"
    : "Reset kata sandi";

  const root = "/api/administration/users";
  const endpoint = account
    ? `${root}/${encodeURIComponent(account.id)}${props.mode === "password" ? "/password-reset" : ""}`
    : root;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hydrated || sending.current || (phase !== "edit" && phase !== "retry")) return;

    const form = event.currentTarget;
    if (!bodyRef.current) {
      const data = new FormData(form);
      const reason = String(data.get("reason") ?? "").trim();
      if (!reason) {
        setMessage("Isi alasan sebelum menyimpan.");
        return;
      }

      const base = { reason, requestId: crypto.randomUUID() };
      const access = {
        operationalRoles: data.getAll("operationalRoles"),
        managementAccess: data.has("managementAccess"),
      };

      if (props.mode === "create") {
        const name = String(data.get("name") ?? "").trim();
        if (!name) {
          setMessage("Isi nama akun.");
          return;
        }

        bodyRef.current = JSON.stringify({
          ...base,
          ...access,
          name,
          email: String(data.get("email") ?? "").trim(),
          password: String(data.get("password") ?? ""),
        });
      } else if (props.mode === "access") {
        bodyRef.current = JSON.stringify({
          ...base,
          ...access,
          expectedUpdatedAt: props.account.updatedAt,
          isActive: data.has("isActive"),
        });
      } else {
        bodyRef.current = JSON.stringify({
          ...base,
          expectedUpdatedAt: props.account.updatedAt,
          newPassword: String(data.get("password") ?? ""),
        });
      }
    }

    sending.current = true;
    setPhase("sending");
    setMessage("");

    try {
      const response = await fetch(endpoint, {
        method: props.mode === "access" ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: bodyRef.current,
      });

      const body = record(await response.json().catch(() => null));
      const change = record(body?.change);
      const validChange = typeof change?.userId === "string" &&
        (account === null || change.userId === account.id) &&
        typeof body?.replayed === "boolean";

      if ((response.status === 200 || response.status === 201) && validChange) {
        bodyRef.current = null;
        form.reset();

        if (props.mode === "create") {
          setPhase("edit");
          setMessage("Akun berhasil dibuat.");
        } else {
          setPhase("saved");
          setMessage(props.mode === "password"
            ? "Kata sandi direset dan sesi akun dicabut."
            : "Akses akun diperbarui.");
        }

        router.refresh();
        return;
      }

      if ([400, 401, 403, 404, 409, 413, 415, 422].includes(response.status) &&
          typeof body?.message === "string") {
        bodyRef.current = null;
        setMessage(body.message);

        if (response.status === 401 || response.status === 403 || response.status === 404 ||
            body.error === "STALE_USER" || body.error === "REQUEST_CONFLICT") {
          form.reset();
          setPhase(response.status === 401 ? "login" : "refresh");
        } else {
          setPhase("edit");
        }
        return;
      }

      setMessage("Hasil belum dapat dipastikan. Kirim ulang permintaan yang sama.");
      setPhase("retry");
    } catch {
      setMessage("Koneksi terputus. Kirim ulang permintaan yang sama.");
      setPhase("retry");
    } finally {
      sending.current = false;
    }
  }

  return (
    <details className="min-w-0 rounded-lg border border-ws-divider bg-ws-surface">
      <summary className="min-h-11 cursor-pointer px-4 py-3 font-medium text-ws-strong focus-visible:outline-2 focus-visible:outline-ws-primary">
        {title}
      </summary>

      <form method="post" onSubmit={submit} className="space-y-4 border-t border-ws-divider p-4">
        <fieldset disabled={!hydrated || phase !== "edit"} className="min-w-0 space-y-4">
          {props.mode === "create" ? (
            <>
              <label className="block text-sm">
                Nama
                <input name="name" autoComplete="off" required maxLength={100} className={fieldClass} />
              </label>
              <label className="block text-sm">
                Email
                <input name="email" type="email" autoComplete="off" required className={fieldClass} />
              </label>
            </>
          ) : null}

          {props.mode !== "access" ? (
            <label className="block text-sm">
              {props.mode === "create" ? "Kata sandi awal" : "Kata sandi baru"}
              <input name="password" type="password" autoComplete="new-password"
                required minLength={12} maxLength={128} className={fieldClass} />
              <span className="mt-1 block text-xs">12–128 karakter.</span>
            </label>
          ) : null}

          {props.mode === "access" ? (
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input name="isActive" type="checkbox" defaultChecked={props.account.isActive} />
              Akun aktif
            </label>
          ) : null}

          {props.mode !== "password" ? (
            <fieldset>
              <legend className="text-sm font-medium">Role</legend>
              {([
                ["HK_STAFF", "Housekeeping Staff"],
                ["HK_SUPERVISOR", "Housekeeping Supervisor"],
              ] as const).map(([value, label]) => (
                <label key={value} className="flex min-h-11 items-center gap-2 text-sm">
                  <input type="checkbox" name="operationalRoles" value={value}
                    defaultChecked={account?.roles.includes(value)} />
                  {label}
                </label>
              ))}
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" name="managementAccess"
                  defaultChecked={account?.roles.includes("MANAGEMENT")} />
                Management
              </label>
              {account?.roles.includes("SYSTEM_ADMIN") ? (
                <p className="text-xs">Akun ini juga memiliki role IT.</p>
              ) : null}
            </fieldset>
          ) : (
            <p className="text-sm">Reset akan mengakhiri sesi login akun ini.</p>
          )}

          <label className="block text-sm">
            Alasan
            <textarea name="reason" required maxLength={2000} rows={3} className={fieldClass} />
          </label>
        </fieldset>

        {message ? (
          <p role={phase === "saved" || message === "Akun berhasil dibuat." ? "status" : "alert"}
            className="break-words text-sm">{message}</p>
        ) : null}

        {phase === "login" ? (
          <Link href="/login" className="ws-button-secondary">Masuk kembali</Link>
        ) : phase === "refresh" ? (
          <button type="button" onClick={() => window.location.reload()} className="ws-button-secondary">
            Muat ulang halaman
          </button>
        ) : phase !== "saved" ? (
          <button type="submit" disabled={!hydrated || phase === "sending"} className="ws-button-secondary">
            {phase === "sending" ? "Menyimpan…" : phase === "retry" ? "Kirim ulang" : title}
          </button>
        ) : null}
      </form>
    </details>
  );
}
