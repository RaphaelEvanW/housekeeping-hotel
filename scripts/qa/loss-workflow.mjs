import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, writeFile, access } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import nextEnv from "@next/env";
import pg from "pg";
import sharp from "sharp";

// This browser runner uses the existing Playwright CLI runtime, outside project dependencies.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
nextEnv.loadEnvConfig(root, true);
const base = "http://localhost:3000";
const output = path.join(root, "output/playwright/loss-workflow-qa");
const results = [];
const resumeStep = Number(process.argv.find(value => value.startsWith("--resume="))?.split("=")[1] ?? "1");
let stepNumber = 0;
let browser;
let db;
let activePage;

async function playwrightRuntime() {
  if (process.env.QA_PLAYWRIGHT_MODULE) {
    const runtimePath = process.env.QA_PLAYWRIGHT_MODULE;
    return import(path.isAbsolute(runtimePath) ? pathToFileURL(runtimePath).href : runtimePath);
  }
  const cache = process.env.npm_config_cache || (process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, "npm-cache") : path.join(homedir(), ".npm"));
  for (const entry of await readdir(path.join(cache, "_npx"), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const runtimePath = path.join(cache, "_npx", entry.name, "node_modules/playwright-core/index.mjs");
    try { await access(runtimePath); } catch { continue; }
    return import(pathToFileURL(runtimePath).href);
  }
  throw new Error("Playwright CLI runtime belum tersedia. Sediakan QA_PLAYWRIGHT_MODULE atau instal runtime CLI sesuai skill Playwright.");
}
async function step(name, run) {
  if (++stepNumber < resumeStep) return;
  console.log("QA: " + name);
  await run();
  results.push({ name, status: "passed" });
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2));
}
async function fixtures() {
  const actor = (await db.query('SELECT id FROM "user" WHERE email=$1', ["supervisor@housekeeping.test"])).rows[0]?.id;
  assert(actor, "Akun Supervisor dev diperlukan.");
  const data = { visit: randomUUID(), item: randomUUID(), borrowing: randomUUID(),
    label: "QA Loss Workflow " + Date.now(), reports: [] };
  await db.query("BEGIN");
  try {
    await db.query('INSERT INTO item (id,name,"normalizedName","createdById","updatedById","updatedAt") VALUES ($1,$2,$3,$4,$4,NOW())', [data.item, data.label, data.label.toLowerCase(), actor]);
    await db.query('INSERT INTO guest_visit (id,"primaryGuestName","normalizedPrimaryGuestName","roomNumber","checkInDate","plannedCheckoutDate","createdById","updatedById","updatedAt") VALUES ($1,$2,$3,$4,CURRENT_DATE,CURRENT_DATE+1,$5,$5,NOW())', [data.visit, data.label, data.label.toLowerCase(), "QA-LOSS", actor]);
    await db.query('INSERT INTO borrowing (id,"guestVisitId","requestHash","primaryGuestNameSnapshot","roomNumberSnapshot","issuedById") VALUES ($1,$2,$3,$4,$5,$6)', [data.borrowing, data.visit, "0".repeat(64), data.label, "QA-LOSS", actor]);
    for (let index = 0; index < 12; index++) {
      const unit = randomUUID(), line = randomUUID(), report = randomUUID();
      await db.query('INSERT INTO item_unit (id,"itemId",name,custody,"createdById","updatedById","updatedAt") VALUES ($1,$2,$3,\'GUEST\',$4,$4,NOW())', [unit, data.item, "QA unit " + index, actor]);
      await db.query('INSERT INTO borrowing_line (id,"borrowingId","unitId","conditionAtIssue") VALUES ($1,$2,$3,\'GOOD\')', [line, data.borrowing, unit]);
      await db.query('INSERT INTO borrowing_loss_report (id,"borrowingLineId",notes,"requestHash","reportedById") VALUES ($1,$2,$3,$4,$5)', [report, line, "Data QA kehilangan " + index, "0".repeat(64), actor]);
      data.reports.push({ unit, line, report });
    }
    await db.query("COMMIT");
  } catch (error) { await db.query("ROLLBACK"); throw error; }
  await writeFile(path.join(output, "fixture.json"), JSON.stringify(data, null, 2));
  return data;
}
async function login(role) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20000); activePage = page;
  await page.goto(base + "/login");
  await page.getByLabel("Email", { exact: true }).fill(role + "@housekeeping.test");
  await page.getByLabel("Kata sandi", { exact: true }).fill(process.env.DEV_TEST_USERS_PASSWORD);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page.waitForURL("**/dashboard");
  return { page, context };
}
async function open(page, trigger) {
  activePage = page;
  await page.getByRole("button", { name: trigger, exact: true }).click();
  const dialog = page.getByRole("dialog"); await dialog.waitFor(); return dialog;
}
async function saved(page, dialog) {
  await dialog.getByText("Pencatatan berhasil disimpan.", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "Kembali ke riwayat", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await page.reload();
}
async function approveReport(page, report) {
  await page.goto(base + "/loss/" + report.report);
  const dialog = await open(page, "Tinjau laporan");
  await dialog.getByRole("combobox").selectOption("APPROVE");
  await dialog.getByRole("button", { name: "Simpan keputusan", exact: true }).click();
  await dialog.getByText("Keputusan laporan kehilangan berhasil dicatat.", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "Kembali ke riwayat", exact: true }).click();
  await dialog.waitFor({ state: "detached" }); await page.reload();
}
async function decide(page, decision, notes = "") {
  const dialog = await open(page, "Tinjau penyelesaian");
  await dialog.getByRole("combobox").selectOption(decision);
  if (notes) await dialog.getByRole("textbox").fill(notes);
  await dialog.getByRole("button", { name: "Simpan", exact: true }).click();
  await saved(page, dialog);
}
async function lineState(line) {
  return (await db.query('SELECT status,"resolutionMethod","resolvedAt" FROM borrowing_line WHERE id=$1', [line])).rows[0];
}
async function main() {
  assert(process.argv.includes("--write-qa-data"), "Runner membuat fixture QA khusus di DB dev. Jalankan dengan --write-qa-data.");
  const target = new URL(process.env.DATABASE_URL);
  assert(["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) && target.pathname === "/housekeeping_dev" && target.username === "housekeeping_dev", "Runner hanya boleh memakai housekeeping_dev lokal.");
  assert(process.env.DEV_TEST_USERS_PASSWORD, "DEV_TEST_USERS_PASSWORD diperlukan.");
  assert(Number.isInteger(resumeStep) && resumeStep >= 1, "Nomor langkah QA harus bilangan positif.");
  const { chromium } = await playwrightRuntime();
  await mkdir(output, { recursive: true });
  db = new pg.Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
  browser = await chromium.launch({ channel: "chrome", headless: false });
  const data = resumeStep > 1
    ? JSON.parse(await readFile(path.join(output, "fixture.json"), "utf8")) : await fixtures();
  if (resumeStep > 1) {
    assert(data.label.startsWith("QA Loss Workflow "), "Hanya fixture QA runner ini yang boleh dilanjutkan.");
    const previous = JSON.parse(await readFile(path.join(output, "results.json"), "utf8"));
    assert(previous.length >= resumeStep - 1, "Langkah pendahuluan belum lulus.");
    results.push(...previous.slice(0, resumeStep - 1));
  }
  const staff = await login("staff"), management = await login("management"), supervisor = await login("supervisor");
  const page = supervisor.page;
  const photo = { name: "qa-receipt.webp", mimeType: "image/webp", buffer: await sharp({ create: { width: 32, height: 32, channels: 3, background: "#131b2e" } }).webp().toBuffer() };
  const go = async (index, actor = supervisor) => {
    activePage = actor.page;
    await actor.page.goto(base + "/loss/" + data.reports[index].report);
    await actor.page.getByRole("heading", { name: "Detail kehilangan", exact: true }).waitFor();
  };
  await step("Staff/Management tanpa tinjau; Supervisor hanya pending; validasi keputusan", async () => {
    for (const actor of [staff, management]) { await go(0, actor); assert.equal(await actor.page.getByRole("button", { name: "Tinjau laporan", exact: true }).count(), 0); }
    await go(0); const dialog = await open(page, "Tinjau laporan");
    await dialog.getByRole("button", { name: "Simpan keputusan", exact: true }).click();
    assert.equal(await dialog.getByRole("combobox").getAttribute("aria-invalid"), "true");
    await page.keyboard.press("Escape"); await approveReport(page, data.reports[0]);
    assert.equal(await page.getByRole("button", { name: "Tinjau laporan", exact: true }).count(), 0);
    assert.equal((await lineState(data.reports[0].line)).status, "OUTSTANDING");
  });
  await step("Kompensasi: validasi, 503 setelah commit, retry identik, keputusan Supervisor", async () => {
    const bodies = []; let count = 0;
    await page.route("**/compensations", async route => {
      bodies.push(route.request().postData());
      if (count++ === 0) { await route.fetch(); await route.fulfill({ status: 503, contentType: "application/json", body: "{}" }); } else await route.continue();
    });
    const dialog = await open(page, "Ajukan kompensasi");
    await dialog.getByRole("button", { name: "Simpan", exact: true }).click();
    assert.equal(await dialog.getByLabel("Nominal kompensasi", { exact: false }).getAttribute("aria-invalid"), "true");
    await dialog.getByLabel("Nominal kompensasi", { exact: false }).fill("150000.5000");
    await dialog.getByLabel("Kode mata uang", { exact: false }).fill("idr");
    await dialog.getByRole("textbox", { name: "Catatan penerimaan", exact: false }).fill("QA kompensasi diterima");
    await dialog.getByRole("button", { name: "Simpan", exact: true }).click();
    await dialog.getByRole("button", { name: "Periksa penyimpanan", exact: true }).waitFor();
    assert(await dialog.getByRole("textbox").first().isDisabled());
    await dialog.getByRole("button", { name: "Periksa penyimpanan", exact: true }).click();
    await saved(page, dialog); assert.equal(bodies[0], bodies[1]); await page.unroute("**/compensations");
    for (const actor of [staff, management]) { await go(0, actor); assert.equal(await actor.page.getByRole("button", { name: "Tinjau penyelesaian", exact: true }).count(), 0); }
    await go(0); await decide(page, "APPROVE");
    assert.equal((await lineState(data.reports[0].line)).resolutionMethod, "COMPENSATION");
  });
  await step("Recovery setelah kompensasi mempertahankan metode/waktu; multipart retry identik", async () => {
    const before = await lineState(data.reports[0].line), bodies = []; let count = 0;
    await page.route("**/recovery", async route => {
      bodies.push(route.request().postDataBuffer());
      if (count++ === 0) { await route.fetch(); await route.fulfill({ status: 503, body: "{}" }); } else await route.continue();
    });
    const dialog = await open(page, "Terima barang ditemukan");
    await dialog.getByLabel("Lokasi penerimaan", { exact: false }).selectOption({ index: 1 });
    await dialog.getByRole("textbox", { name: "Catatan", exact: false }).fill("QA unit asli ditemukan");
    await dialog.locator('input[type="file"]').setInputFiles(photo);
    await dialog.getByRole("button", { name: "Simpan", exact: true }).click();
    await dialog.getByRole("button", { name: "Periksa penyimpanan", exact: true }).waitFor();
    assert(await dialog.getByRole("combobox").first().isDisabled());
    await dialog.getByRole("button", { name: "Periksa penyimpanan", exact: true }).click();
    await saved(page, dialog); assert.deepEqual(bodies[0], bodies[1]); await page.unroute("**/recovery");
    assert.deepEqual(await lineState(data.reports[0].line), before);
    await page.getByRole("heading", { name: "Penerimaan unit asli", exact: true }).waitFor();
  });
  await step("Barang pengganti: foto wajib, pilih jenis, persetujuan membuat tepat satu unit", async () => {
    await approveReport(page, data.reports[1]); const dialog = await open(page, "Ajukan barang pengganti");
    await dialog.locator("summary").filter({ hasText: "Pilih jenis barang" }).click();
    await dialog.getByLabel("Cari jenis barang untuk filter", { exact: true }).fill(data.label);
    await dialog.getByRole("button", { name: data.label, exact: true }).click();
    await dialog.getByLabel("Barang pengganti sudah diterima secara fisik", { exact: false }).check();
    await dialog.getByRole("textbox", { name: "Catatan penerimaan", exact: false }).fill("QA barang pengganti diterima");
    await dialog.getByRole("button", { name: "Simpan", exact: true }).click();
    assert.equal(await dialog.locator('input[type="file"]').getAttribute("aria-invalid"), "true");
    await dialog.locator('input[type="file"]').setInputFiles(photo);
    await dialog.getByRole("button", { name: "Simpan", exact: true }).click(); await saved(page, dialog);
    const before = Number((await db.query('SELECT COUNT(*) AS count FROM item_unit WHERE "itemId"=$1', [data.item])).rows[0].count);
    await decide(page, "APPROVE");
    const after = Number((await db.query('SELECT COUNT(*) AS count FROM item_unit WHERE "itemId"=$1', [data.item])).rows[0].count);
    assert.equal(after, before + 1); assert.equal((await lineState(data.reports[1].line)).resolutionMethod, "REPLACEMENT");
  });
  await step("Penghapusan: hanya Supervisor mengajukan; Management memutuskan dengan alasan wajib", async () => {
    await approveReport(page, data.reports[2]);
    for (const actor of [staff, management]) { await go(2, actor); assert.equal(await actor.page.getByRole("button", { name: "Ajukan penghapusan kewajiban", exact: true }).count(), 0); }
    await go(2); let dialog = await open(page, "Ajukan penghapusan kewajiban");
    await dialog.getByRole("textbox").fill("QA dasar penghapusan"); await dialog.getByRole("button", { name: "Simpan", exact: true }).click(); await saved(page, dialog);
    assert.equal(await page.getByRole("button", { name: "Tinjau penyelesaian", exact: true }).count(), 0);
    await go(2, management); dialog = await open(management.page, "Tinjau penyelesaian");
    await dialog.getByRole("combobox").selectOption("APPROVE"); await dialog.getByRole("button", { name: "Simpan", exact: true }).click();
    assert.equal(await dialog.getByRole("textbox").getAttribute("aria-invalid"), "true");
    await dialog.getByRole("textbox").fill("QA disetujui Management"); await dialog.getByRole("button", { name: "Simpan", exact: true }).click(); await saved(management.page, dialog);
    assert.equal((await lineState(data.reports[2].line)).resolutionMethod, "WRITE_OFF");
  });
  await step("Recovery langsung menyelesaikan kewajiban sebagai PHYSICAL_RECOVERY", async () => {
    await approveReport(page, data.reports[3]); await approveReport(page, data.reports[4]); await go(3);
    const dialog = await open(page, "Terima barang ditemukan");
    await dialog.getByLabel("Lokasi penerimaan", { exact: false }).selectOption({ index: 1 });
    await dialog.getByRole("textbox", { name: "Catatan", exact: false }).fill("QA penerimaan langsung");
    await dialog.locator('input[type="file"]').setInputFiles(photo);
    await dialog.getByRole("button", { name: "Simpan", exact: true }).click(); await saved(page, dialog);
    assert.equal((await lineState(data.reports[3].line)).resolutionMethod, "PHYSICAL_RECOVERY");
  });
  await step("390x500: keyboard, body scroll, header/footer, Escape", async () => {
    await go(4); await page.setViewportSize({ width: 390, height: 500 });
    const dialog = await open(page, "Terima barang ditemukan");
    await dialog.getByLabel("Lokasi penerimaan", { exact: false }).focus(); await page.keyboard.press("Tab");
    assert(await dialog.getByLabel("Kondisi unit", { exact: false }).evaluate(element => element === document.activeElement));
    const footer = await dialog.locator("footer").boundingBox(); assert(footer.y >= 0 && footer.y + footer.height <= 500);
    await page.screenshot({ path: path.join(output, "short-screen.png") });
    await page.keyboard.press("Escape"); assert.equal(await page.getByRole("dialog").count(), 0);
    await page.setViewportSize({ width: 1280, height: 800 });
  });
  await step("Koneksi putus sebelum simpan: pilihan/catatan terkunci dan retry identik", async () => {
    const bodies = []; let count = 0;
    await page.route("**/compensations", async route => { bodies.push(route.request().postData()); if (count++ === 0) await route.abort("failed"); else await route.continue(); });
    const dialog = await open(page, "Ajukan kompensasi");
    await dialog.getByLabel("Nominal kompensasi", { exact: false }).fill("250"); await dialog.getByLabel("Kode mata uang", { exact: false }).fill("IDR");
    await dialog.getByRole("textbox", { name: "Catatan penerimaan", exact: false }).fill("QA respons putus");
    await dialog.getByRole("button", { name: "Simpan", exact: true }).click(); await dialog.getByRole("button", { name: "Periksa penyimpanan", exact: true }).waitFor();
    assert(await dialog.getByRole("textbox").first().isDisabled()); await dialog.getByRole("button", { name: "Periksa penyimpanan", exact: true }).click();
    await saved(page, dialog); assert.equal(bodies[0], bodies[1]); await page.unroute("**/compensations");
  });
  await step("Keputusan paralel dan return saat keputusan berjalan ditolak tanpa sukses palsu", async () => {
    await go(5); let dialog = await open(page, "Tinjau laporan");
    const response = await supervisor.context.request.post(base + "/api/borrowing-loss-reports/" + data.reports[5].report + "/decision", { headers: { Origin: base }, data: { requestId: randomUUID(), decision: "REJECT" } }); assert.equal(response.status(), 200);
    await dialog.getByRole("combobox").selectOption("APPROVE"); await dialog.getByRole("button", { name: "Simpan keputusan", exact: true }).click(); await dialog.getByRole("alert").waitFor();
    assert.equal(await dialog.getByText("Keputusan laporan kehilangan berhasil dicatat.", { exact: true }).count(), 0); await page.keyboard.press("Escape");
    await go(6); dialog = await open(page, "Tinjau laporan"); const location = (await db.query('SELECT id FROM location WHERE "isActive"=true AND code<>\'WITH_GUEST\' LIMIT 1')).rows[0].id;
    let returnStatus;
    await page.route("**/decision", async route => {
      const returned = await supervisor.context.request.post(base + "/api/returns", { headers: { Origin: base }, multipart: { data: JSON.stringify({ requestId: randomUUID(), guestVisitId: data.visit, defaultLocationId: location, lines: [{ borrowingLineId: data.reports[6].line, condition: "GOOD" }] }), "photo-0": photo } });
      returnStatus = returned.status(); await route.continue();
    });
    await dialog.getByRole("combobox").selectOption("APPROVE"); await dialog.getByRole("button", { name: "Simpan keputusan", exact: true }).click(); await dialog.getByRole("alert").waitFor();
    assert.equal(returnStatus, 201); assert.equal(await dialog.getByText("Keputusan laporan kehilangan berhasil dicatat.", { exact: true }).count(), 0);
    await page.unroute("**/decision"); await page.screenshot({ path: path.join(output, "return-conflict.png") });
  });
  await step("Pengajuan pending setelah recovery hanya dapat ditolak; kewajiban tetap selesai", async () => {
    await go(4);
    let dialog = await open(page, "Terima barang ditemukan");
    await dialog.getByLabel("Lokasi penerimaan", { exact: false }).selectOption({ index: 1 });
    await dialog.getByRole("textbox", { name: "Catatan", exact: false }).fill("QA ditemukan ketika pengajuan masih pending");
    await dialog.locator('input[type="file"]').setInputFiles(photo);
    await dialog.getByRole("button", { name: "Simpan", exact: true }).click(); await saved(page, dialog);
    const before = await lineState(data.reports[4].line);
    dialog = await open(page, "Tinjau penyelesaian");
    assert.equal(await dialog.getByRole("combobox").locator('option[value="APPROVE"]').count(), 0);
    await dialog.getByRole("combobox").selectOption("REJECT");
    await dialog.getByRole("button", { name: "Simpan", exact: true }).click(); await saved(page, dialog);
    assert.deepEqual(await lineState(data.reports[4].line), before);
    await page.getByRole("heading", { name: "Kompensasi · Ditolak", exact: true }).waitFor();
  });
  await step("Recovery terlambat setelah replacement/write-off mempertahankan keputusan dan waktu", async () => {
    for (const index of [1, 2]) {
      await go(index); const before = await lineState(data.reports[index].line);
      const dialog = await open(page, "Terima barang ditemukan");
      await dialog.getByLabel("Lokasi penerimaan", { exact: false }).selectOption({ index: 1 });
      await dialog.getByRole("textbox", { name: "Catatan", exact: false }).fill("QA unit asli diterima setelah settlement");
      await dialog.locator('input[type="file"]').setInputFiles(photo);
      await dialog.getByRole("button", { name: "Simpan", exact: true }).click(); await saved(page, dialog);
      assert.deepEqual(await lineState(data.reports[index].line), before);
    }
  });
  await step("Daftar global: pencarian, semua status, pagination dan detail laporan", async () => {
    activePage = page; await page.goto(base + "/loss");
    await page.getByLabel("Cari laporan", { exact: true }).fill(data.label);
    await page.locator("summary").filter({ hasText: "Menunggu keputusan" }).click();
    await page.getByRole("button", { name: "Semua status", exact: true }).click();
    await page.getByRole("button", { name: "Terapkan", exact: true }).click();
    await page.getByText("12 laporan · Terbaru lebih dulu", { exact: true }).waitFor();
    assert.equal(await page.getByRole("link", { name: /^Lihat laporan/ }).count(), 10);
    await page.getByRole("link", { name: "Berikutnya", exact: true }).click();
    await page.getByText("Menampilkan 11–12 dari 12 laporan", { exact: true }).waitFor();
    assert.equal(await page.getByRole("link", { name: /^Lihat laporan/ }).count(), 2);
    await page.getByRole("link", { name: /^Lihat laporan/ }).first().click();
    await page.getByRole("heading", { name: "Detail kehilangan", exact: true }).waitFor();
    await page.screenshot({ path: path.join(output, "detail-verified.png") });
  });
  assert(stepNumber >= resumeStep, "Langkah QA yang diminta tidak tersedia.");
  console.log(JSON.stringify({ fixture: data.visit, results }, null, 2));
}
try { await main(); } catch (error) {
  if (activePage) await activePage.screenshot({ path: path.join(output, "failure.png") }).catch(() => {});
  console.error(error); process.exitCode = 1;
} finally { await browser?.close(); await db?.end(); }
