import { expect, it } from "vitest";

import { prepareStockReturnUpload } from "../../src/lib/stock-return-upload";

const signature = new Blob(["png"], { type: "image/png" });
import type { ReceiveStockReturnInput } from "../../src/server/receive-stock-return-input";

const payload: ReceiveStockReturnInput = {
  requestId: "4eafecfd-1ea4-4f5a-a93b-899099108d41",
  guestVisitId: "19f62948-b906-4b33-9eba-e87aa514bbad",
  defaultLocationId: "ca66058a-2d59-4144-86f4-9fe74ba9c3fa",
  lines: [{
    borrowingLineId: "133a7814-310b-44ad-b60d-7cf0c0d3a280",
    quantity: 2,
    condition: "GOOD",
    needsCare: true,
  }],
};

it("allows good stock needing care to be returned without photos", async () => {
  const upload = await prepareStockReturnUpload(payload, [], signature);
  const form = await new Response(upload.body, {
    headers: { "Content-Type": upload.contentType },
  }).formData();

  expect(JSON.parse(String(form.get("data")))).toEqual(payload);
  expect(form.getAll("photo-0")).toEqual([]);
});

it("requires transaction photos when any returned stock is damaged", async () => {
  const damaged: ReceiveStockReturnInput = {
    ...payload,
    lines: [{ ...payload.lines[0], condition: "DAMAGED" }],
  };

  await expect(prepareStockReturnUpload(damaged, [], signature)).rejects.toThrow(
    "Tambahkan foto jika ada barang yang dikembalikan dalam kondisi rusak.",
  );
});

it("sends photos once for the transaction when one loan is split into multiple rows", async () => {
  const split: ReceiveStockReturnInput = {
    ...payload,
    lines: [
      { ...payload.lines[0], quantity: 3, needsCare: false },
      { ...payload.lines[0], quantity: 2, condition: "DAMAGED" },
    ],
  };
  const photo = new File(["test upload bytes"], "return.png", {
    type: "image/png",
  });

  const upload = await prepareStockReturnUpload(split, [photo], signature);
  const form = await new Response(upload.body, {
    headers: { "Content-Type": upload.contentType },
  }).formData();

  expect(JSON.parse(String(form.get("data")))).toEqual(split);
  const files = form.getAll("photo-0");
  expect(files).toHaveLength(1);
  expect(files[0]).toBeInstanceOf(File);
  expect(await (files[0] as File).text()).toBe("test upload bytes");
  expect(form.has("photo-1")).toBe(false);
});
