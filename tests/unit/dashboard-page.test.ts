import { createElement, isValidElement, Suspense, type ReactElement } from "react";
import { headers } from "next/headers";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

import DashboardPage from "../../src/app/(workspace)/dashboard/page";
import DashboardError from "../../src/app/(workspace)/dashboard/error";
import DashboardLayout from "../../src/app/(workspace)/dashboard/layout";
import DashboardLoading from "../../src/app/(workspace)/dashboard/loading";
import { getDashboardSummary } from "../../src/server/dashboard-summary";
import { requireActiveUser } from "../../src/server/require-active-user";

vi.mock("../../src/server/dashboard-summary", () => ({
  getDashboardSummary: vi.fn(),
}));
vi.mock("../../src/server/require-active-user", () => ({
  requireActiveUser: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string): never => {
    throw new Error(`REDIRECT:${path}`);
  },
}));
vi.mock("next/headers", () => ({ headers: vi.fn() }));

const mockSummary = vi.mocked(getDashboardSummary);
const mockUser = vi.mocked(requireActiveUser);
const user = { id: "reader", name: "Petugas uji", isActive: true as const };

const summary: Awaited<ReturnType<typeof getDashboardSummary>> = {
  inventory: {
    registeredQuantity: 1234,
    ready: 751,
    borrowed: 23,
    inCare: 26,
    pendingVerification: 6,
    missing: 5,
    lost: 11,
    retired: 8,
  },
  legacyOutstandingUnits: 0,
  audits: {
    frozenItems: 3,
    active: [
      {
        id: "audit-1",
        sessionCode: "AUD-2026-001",
        department: "HK",
        auditDate: new Date("2026-12-17T00:00:00Z"),
        itemCount: 3,
      },
    ],
  },
  recentMovements: [
    {
      id: "move-1",
      type: "BORROW",
      quantity: 2,
      createdAt: new Date("2026-12-17T03:00:00Z"),
      itemName: "Handuk <b>",
    },
  ],
};

function displayedCounts(html: string) {
  return Object.fromEntries(
    Array.from(
      html.matchAll(/<dt[^>]*>(?:<span[^>]*><\/span>)?([^<]+)<\/dt><dd[^>]*>([^<]+)<\/dd>/gu),
      ([, label, count]) => [label, count],
    ),
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  mockUser.mockResolvedValue({ ...user, roles: ["HK_STAFF"] });
  mockSummary.mockResolvedValue(summary);
});

it("does not read the summary when the session guard redirects", async () => {
  mockUser.mockRejectedValueOnce(new Error("REDIRECT:/login"));

  await expect(DashboardPage()).rejects.toThrow("REDIRECT:/login");
  expect(mockSummary).not.toHaveBeenCalled();
});

it("denies IT-only access before reading the summary", async () => {
  mockUser.mockResolvedValueOnce({ ...user, roles: ["SYSTEM_ADMIN"] });

  await expect(DashboardPage()).rejects.toThrow("REDIRECT:/access-denied");
  expect(mockSummary).not.toHaveBeenCalled();
});

it.each([
  { roles: ["HK_STAFF"] },
  { roles: ["HK_SUPERVISOR"] },
  { roles: ["MANAGEMENT"] },
  { roles: ["SYSTEM_ADMIN", "MANAGEMENT"] },
] as const)("reads the summary for $roles", async ({ roles }) => {
  mockUser.mockResolvedValueOnce({ ...user, roles: [...roles] });

  const html = renderToStaticMarkup(await DashboardPage());

  expect(mockSummary).toHaveBeenCalledTimes(1);
  expect(displayedCounts(html)["Siap dipinjam"]).toBe("751");
});

it("asks the service only for the caller's departments", async () => {
  renderToStaticMarkup(await DashboardPage());
  expect(mockSummary).toHaveBeenLastCalledWith(["HK"], { includeActivity: true });

  mockUser.mockResolvedValueOnce({ ...user, roles: ["HK_STAFF", "FB_SUPERVISOR"] });
  renderToStaticMarkup(await DashboardPage());
  expect(mockSummary).toHaveBeenLastCalledWith(["HK", "FB"], { includeActivity: true });
});

it("displays quantity counts from the stock model without unit-level or demo figures", async () => {
  const html = renderToStaticMarkup(await DashboardPage());

  expect(displayedCounts(html)).toEqual({
    "Siap dipinjam": "751",
    "Sedang dipinjam": "23",
    "Dalam maintenance": "26",
    "Pending verifikasi": "6",
    "Hilang": "5",
    "Total stok tercatat": "1.234",
    "Dikonfirmasi hilang": "11",
    "Barang Pensiun": "8",
  });
  expect(html).not.toMatch(/Data demonstrasi|Okupansi hotel|Permintaan baru|Unit fisik terdaftar/iu);
  expect(html).not.toContain("model lama");
});

it("shows shortcuts only for permitted destinations", async () => {
  let html = renderToStaticMarkup(await DashboardPage());
  expect(html).toContain('href="/inventory"');
  expect(html).toContain('href="/guests?status=ALL"');
  expect(html).toContain('href="/maintenance"');
  expect(html).toContain('href="/inventory/stock-loss"');
  expect(html).not.toContain('href="/audit"');

  mockUser.mockResolvedValueOnce({ ...user, roles: ["AUDIT"] });
  html = renderToStaticMarkup(await DashboardPage());
  expect(html).toContain('href="/audit"');
  expect(html).toContain('href="/inventory/stock-loss"');
});

it("lists active audit freezes and the latest stock movements", async () => {
  const html = renderToStaticMarkup(await DashboardPage());

  expect(html).toContain("AUD-2026-001");
  expect(html).toContain("barang sedang di-freeze");
  expect(html).toContain("Dipinjam");
  expect(html).toContain("Handuk &lt;b&gt;");
  expect(html).not.toContain("<b>");
});

it("shows an empty audit state and warns about open unit-model borrowings", async () => {
  mockSummary.mockResolvedValueOnce({
    ...summary,
    legacyOutstandingUnits: 4,
    audits: { frozenItems: 0, active: [] },
    recentMovements: [],
  });

  const html = renderToStaticMarkup(await DashboardPage());

  expect(html).toContain("Tidak ada audit stok yang sedang berjalan.");
  expect(html).toContain("Belum ada pergerakan stok.");
  expect(html).toContain("4 unit dari peminjaman model lama");
});

it("shows real zero counts when no stock has been recorded", async () => {
  mockSummary.mockResolvedValueOnce({
    ...summary,
    inventory: {
      registeredQuantity: 0, ready: 0, borrowed: 0, inCare: 0,
      pendingVerification: 0, missing: 0, lost: 0, retired: 0,
    },
  });

  const html = renderToStaticMarkup(await DashboardPage());

  expect(html).toContain("Belum ada stok tercatat.");
  expect(Object.values(displayedCounts(html))).toEqual(Array(8).fill("0"));
});

it("lets unexpected read failures reach the route error boundary", async () => {
  mockSummary.mockRejectedValueOnce(new Error("dashboard unavailable"));

  await expect(DashboardPage()).rejects.toThrow("dashboard unavailable");
});

it("renders accessible loading feedback via route loading.tsx", () => {
  const html = renderToStaticMarkup(createElement(DashboardLoading));

  expect(html).toContain('aria-busy="true"');
  expect(html).toContain('role="status"');
  expect(html).toContain("Memuat ringkasan operasional…");
});

it("keeps DashboardLayout as a static passthrough without blocking headers()", () => {
  const children = createElement("p", null, "Dashboard results");
  expect(DashboardLayout({ children })).toBe(children);
});

it("shows a safe retry state after summary errors", () => {
  const html = renderToStaticMarkup(
    createElement(DashboardError, {
      error: new Error("private database detail"),
      retry: vi.fn(),
    }),
  );

  expect(html).toContain('role="alert"');
  expect(html).toContain("Ringkasan operasional belum dapat dimuat.");
  expect(html).toContain("Coba lagi");
  expect(html).not.toContain("private database detail");
});
