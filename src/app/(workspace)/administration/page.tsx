import { LiveFilterClear, LiveFilterForm, LiveFilterPending, LiveFilterScope } from "@/components/live-filters";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { PendingLink } from "@/components/pending-link";
import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { hasPermission } from "@/lib/permissions";
import { getAccount, listAccounts } from "@/server/account-administration";
import {
  accountIdSchema,
  listAccountsInputSchema,
} from "@/server/account-administration-input";
import { requireActiveUser } from "@/server/require-active-user";
import { AccountForm } from "./account-form";

export const metadata: Metadata = { title: "Administrasi | Housekeeping" };

const path = "/administration";
const querySchema = listAccountsInputSchema.extend({
  userId: accountIdSchema.optional(),
  auditPage: listAccountsInputSchema.shape.page,
});

const roleLabels: Record<string, string> = {
  HK_STAFF: "Housekeeping Staff",
  HK_SUPERVISOR: "Housekeeping Supervisor",
  MANAGEMENT: "Management",
  SYSTEM_ADMIN: "IT",
};

const actionLabels: Record<string, string> = {
  ACCOUNT_CREATED: "Akun dibuat",
  ACCOUNT_ACCESS_CHANGED: "Akses diperbarui",
  ACCOUNT_PASSWORD_RESET: "Kata sandi direset",
};

const time = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Jakarta",
});

function rolesText(roles: string[]) {
  return roles.map(role => roleLabels[role] ?? role).join(", ") || "Tanpa role";
}

function accessText(access: { isActive: boolean | null; roles: string[] }) {
  const status = access.isActive === null ? "Status tidak tersedia"
    : access.isActive ? "Aktif" : "Nonaktif";
  return `${status} · ${rolesText(access.roles)}`;
}

function Pagination({ label, page, totalPages, href }: {
  label: string;
  page: number;
  totalPages: number;
  href: (page: number) => string;
}) {
  const last = Math.max(1, totalPages);

  return (
    <nav aria-label={label} className="flex flex-wrap items-center gap-3 text-sm">
      {page > 1 ? <PendingLink href={href(page - 1)} className="ws-button-secondary">Sebelumnya</PendingLink> : null}
      <span className="tabular-nums">Halaman {page} dari {last}</span>
      {page < last && page < 1000 ? (
        <PendingLink href={href(page + 1)} className="ws-button-secondary">Berikutnya</PendingLink>
      ) : null}
    </nav>
  );
}

export default async function AdministrationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireActiveUser();
  if (!hasPermission(actor.roles, "administration:view")) redirect("/access-denied");

  const raw = await searchParams;
  const parsed = querySchema.safeParse({
    ...raw,
    role: raw.role === "" ? undefined : raw.role,
  });
  if (!parsed.success) redirect(path);

  const { q, status, role, page, pageSize, userId, auditPage } = parsed.data;
  const canCreate = hasPermission(actor.roles, "administration:users:create");
  const canUpdate = hasPermission(actor.roles, "administration:users:update");

  function href(target: number, selected?: string, audit = 1) {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (status !== "ALL") params.set("status", status);
    if (role) params.set("role", role);
    if (target !== 1) params.set("page", String(target));
    if (pageSize !== 10) params.set("pageSize", String(pageSize));
    if (selected) {
      params.set("userId", selected);
      if (audit !== 1) params.set("auditPage", String(audit));
    }
    return params.size ? `${path}?${params}` : path;
  }

  const heading = (
    <WorkspacePageHeading>
      <h1 className="text-2xl font-semibold text-ws-strong">Administrasi</h1>
      <p className="mt-1 text-sm">Akun staf dan riwayat perubahan akses.</p>
    </WorkspacePageHeading>
  );

  if (userId) {
    const result = await getAccount({ userId, page: String(auditPage), pageSize: "10" });
    if (!result) notFound();
    if (auditPage > Math.max(1, result.pagination.totalPages)) redirect(href(page, userId));

    const { user, events, pagination } = result;
    const target = {
      id: user.id,
      updatedAt: user.updatedAt.toISOString(),
      isActive: user.isActive,
      roles: user.roles,
    };

    return (
      <main className="mx-auto max-w-[1440px] space-y-6 p-4 md:p-6 lg:p-8">
        {heading}
        <Link href={href(page)} className="ws-button-secondary">Kembali ke daftar akun</Link>

        <section className="space-y-2 rounded-lg border border-ws-divider bg-ws-surface p-4">
          <h2 className="break-words text-lg font-semibold text-ws-strong">{user.name}</h2>
          <p className="break-all text-sm">{user.email}</p>
          <p className="text-sm">{accessText(user)}</p>
        </section>

        {canUpdate ? (
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <AccountForm key={`access:${user.id}:${target.updatedAt}`} mode="access" account={target} />
            <AccountForm key={`password:${user.id}:${target.updatedAt}`} mode="password" account={target} />
          </div>
        ) : null}

        <section aria-labelledby="account-audit-title" className="space-y-3">
          <h2 id="account-audit-title" className="font-semibold text-ws-strong">Riwayat perubahan</h2>
          {events.length ? (
            <ol className="divide-y divide-ws-divider rounded-lg border border-ws-divider bg-ws-surface">
              {events.map(event => (
                <li key={event.id} className="space-y-2 p-4 text-sm">
                  <h3 className="font-medium text-ws-strong">{actionLabels[event.action] ?? event.action}</h3>
                  <p className="break-words text-xs">
                    {time.format(event.recordedAt)} WIB · {event.recordedBy.name}
                  </p>
                  {event.reason ? <p className="whitespace-pre-wrap break-words">{event.reason}</p> : null}
                  {event.action !== "ACCOUNT_PASSWORD_RESET" && event.before ? (
                    <p>Sebelum: {accessText(event.before)}</p>
                  ) : null}
                  {event.action !== "ACCOUNT_PASSWORD_RESET" && event.after ? (
                    <p>Sesudah: {accessText(event.after)}</p>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : <p className="text-sm">Belum ada perubahan tercatat.</p>}

          <Pagination label="Halaman riwayat akun" page={auditPage}
            totalPages={pagination.totalPages} href={targetPage => href(page, userId, targetPage)} />
        </section>
      </main>
    );
  }

  const { users, pagination } = await listAccounts({
    q, status, role, page: String(page), pageSize: String(pageSize),
  });
  if (page > Math.max(1, pagination.totalPages)) redirect(href(1));

  const inputClass =
    "mt-1 block min-h-11 max-w-full rounded-md border border-ws-control bg-ws-inset px-3 text-sm focus-visible:outline-2 focus-visible:outline-ws-primary";

  return (
    <main className="mx-auto max-w-[1440px] space-y-6 p-4 md:p-6 lg:p-8">
      {heading}
      {canCreate ? <div className="max-w-2xl"><AccountForm mode="create" /></div> : null}

      <section aria-labelledby="accounts-title" className="space-y-4">
        <h2 id="accounts-title" className="font-semibold text-ws-strong">Daftar akun</h2>
        <LiveFilterScope>
        <LiveFilterForm defaults={{ status: "ALL" }} className="flex flex-wrap items-end gap-3">
          <label className="min-w-0 flex-1 basis-56 text-sm">
            Nama atau email
            <input type="search" name="q" maxLength={200} defaultValue={q}
              placeholder="Contoh: nama staf atau email" className={`${inputClass} w-full`} />
          </label>
          <label className="min-w-0 flex-1 basis-32 text-sm sm:flex-none">
            Status
            <select name="status" defaultValue={status} className={`${inputClass} w-full`}>
              <option value="ALL">Semua status</option>
              <option value="ACTIVE">Aktif</option>
              <option value="INACTIVE">Nonaktif</option>
            </select>
          </label>
          <label className="min-w-0 flex-1 basis-32 text-sm sm:flex-none">
            Role
            <select name="role" defaultValue={role ?? ""} className={`${inputClass} w-full`}>
              <option value="">Semua role</option>
              {Object.entries(roleLabels).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          {q || status !== "ALL" || role ? <LiveFilterClear className="ws-button-secondary size-11 shrink-0 p-0!" /> : null}
        </LiveFilterForm>

        <LiveFilterPending>
        {users.length ? (
          <ul className="divide-y divide-ws-divider rounded-lg border border-ws-divider bg-ws-surface">
            {users.map(user => (
              <li key={user.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="break-words font-medium text-ws-strong">{user.name}</p>
                  <p className="break-all text-sm">{user.email}</p>
                  <p className="mt-1 text-xs">{accessText(user)}</p>
                </div>
                <Link href={href(page, user.id)} aria-label={`Detail akun ${user.name}`}
                  className="ws-button-secondary">Detail akun</Link>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm">Tidak ada akun yang sesuai.</p>}
        </LiveFilterPending>

        <Pagination label="Halaman daftar akun" page={page}
          totalPages={pagination.totalPages} href={href} />
        </LiveFilterScope>
      </section>
    </main>
  );
}
