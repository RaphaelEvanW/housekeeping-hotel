import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { hasPermission } from "@/lib/permissions";
import { requireActiveUser } from "@/server/require-active-user";
import { getStockAuditDetail } from "@/server/stock-audit";

import { AuditSessionDetail } from "./audit-session-detail";

export const metadata: Metadata = { title: "Detail Sesi Audit | Housekeeping" };

export default async function AuditDetailPage({
  params,
}: {
  params: Promise<{ auditId: string }>;
}) {
  const user = await requireActiveUser();
  if (!hasPermission(user.roles, "audit:view")) redirect("/access-denied");

  const { auditId } = await params;
  const audit = await getStockAuditDetail(auditId);
  if (!audit) notFound();

  return (
    <main className="mx-auto flex max-w-[1440px] flex-col gap-6 p-4 md:p-6 lg:p-8">
      <div>
        <Link href="/audit" className="text-xs font-medium text-ws-primary hover:underline">
          ← Kembali ke Daftar Audit
        </Link>
      </div>
      <AuditSessionDetail
        audit={audit}
        canManage={hasPermission(user.roles, "audit:manage")}
      />
    </main>
  );
}
