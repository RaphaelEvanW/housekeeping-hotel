import { expect, it } from "vitest";

import { prepareStockReceiptUpload } from "../../src/lib/stock-receipt-upload";

const input = {
  requestId: "4eafecfd-1ea4-4f5a-a93b-899099108d41",
  itemId: "19f62948-b906-4b33-9eba-e87aa514bbad",
  initialLocationId: "ca66058a-2d59-4144-86f4-9fe74ba9c3fa",
  quantity: 10,
};

it("uploads quantity and one transaction photo group", async () => {
  const photo = new File(["photo bytes"], "initial.png", { type: "image/png" });
  const upload = await prepareStockReceiptUpload(input, [photo]);
  const form = await new Response(upload.body, {
    headers: { "Content-Type": upload.contentType },
  }).formData();

  expect(JSON.parse(String(form.get("data")))).toEqual(input);
  expect(form.getAll("photo-0")).toHaveLength(1);
  expect(form.has("photo-1")).toBe(false);
});

it("rejects stock registration without initial photos", async () => {
  await expect(prepareStockReceiptUpload(input, [])).rejects.toThrow(
    "Tambahkan minimal satu foto kondisi awal barang.",
  );
});
