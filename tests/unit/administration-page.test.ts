import { beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import AdministrationPage from "../../src/app/(workspace)/administration/page";
import { listAccounts } from "../../src/server/account-administration";
import { requireActiveUser } from "../../src/server/require-active-user";

vi.mock("../../src/server/account-administration", () => ({ listAccounts: vi.fn(), getAccount: vi.fn() }));
vi.mock("../../src/server/require-active-user", () => ({ requireActiveUser: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string): never => { throw new Error(`REDIRECT:${path}`); },
  notFound: (): never => { throw new Error("NOT_FOUND"); },
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/administration",
  useSearchParams: () => new URLSearchParams(),
}));

const list = vi.mocked(listAccounts);
const user = vi.mocked(requireActiveUser);

beforeEach(() => {
  vi.clearAllMocks();
  user.mockResolvedValue({ id: "it", name: "IT", isActive: true, roles: ["SYSTEM_ADMIN"] });
  list.mockResolvedValue({
    users: [],
    pagination: { page: 1, pageSize: 10, total: 0, totalPages: 0, hasNextPage: false },
  } as unknown as Awaited<ReturnType<typeof listAccounts>>);
});

it("keeps account filters live: no GET form, no Terapkan, no clear button without filters", async () => {
  const html = renderToStaticMarkup(await AdministrationPage({ searchParams: Promise.resolve({}) }));
  expect(html).toContain('name="q"');
  expect(html).not.toContain('method="get"');
  expect(html).not.toContain("Terapkan");
  expect(html).not.toContain('aria-label="Hapus filter"');
});

it("offers a clear button once a filter is applied", async () => {
  const html = renderToStaticMarkup(await AdministrationPage({ searchParams: Promise.resolve({ role: "HK_STAFF" }) }));
  expect(html).toMatch(/<button[^>]*aria-label="Hapus filter"[^>]*type="button"|<button[^>]*type="button"[^>]*aria-label="Hapus filter"/u);
});

it("sends a role without administration access to access-denied", async () => {
  user.mockResolvedValueOnce({ id: "hk", name: "HK", isActive: true, roles: ["HK_STAFF"] });
  await expect(AdministrationPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("REDIRECT:/access-denied");
});
