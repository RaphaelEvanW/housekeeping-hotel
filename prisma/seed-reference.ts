import type { Prisma } from "../src/generated/prisma/client";

export async function seedReferenceData(tx: Prisma.TransactionClient) {
  // Skip existing codes so reruns never overwrite operational edits or assignments.
  await tx.role.createMany({
    data: [
      { code: "HK_STAFF", name: "Housekeeping Staff" },
      { code: "HK_SUPERVISOR", name: "HK Supervisor" },
      { code: "FB_STAFF", name: "Food & Beverage Staff" },
      { code: "FB_SUPERVISOR", name: "Food & Beverage Supervisor" },
      { code: "AUDIT", name: "Stock Auditor" },
      { code: "FRONT_OFFICE", name: "Front Office" },
      { code: "DUTY_MANAGER", name: "Duty Manager" },
      { code: "MANAGEMENT", name: "Management" },
      { code: "SYSTEM_ADMIN", name: "System Admin / IT" },
    ],
    skipDuplicates: true,
  });
  await tx.location.createMany({
    data: [
      { code: "HK_MAIN_STORAGE", name: "HK Main Storage" },
      { code: "FB_MAIN_STORAGE", name: "FB Main Storage" },
      { code: "WITH_GUEST", name: "Bersama tamu" },
    ],
    skipDuplicates: true,
  });
}
