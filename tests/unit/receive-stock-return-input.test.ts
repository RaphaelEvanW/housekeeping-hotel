import { expect, it } from "vitest";

import { receiveStockReturnInputSchema } from "@/server/receive-stock-return-input";

const requestId = "4eafecfd-1ea4-4f5a-a93b-899099108d41";
const guestVisitId = "19f62948-b906-4b33-9eba-e87aa514bbad";
const defaultLocationId = "ca66058a-2d59-4144-86f4-9fe74ba9c3fa";
const borrowingLineId = "133a7814-310b-44ad-b60d-7cf0c0d3a280";

const request = { requestId, guestVisitId, defaultLocationId };

it("accepts a return split by care needs for the same borrowing line", () => {
  const result = receiveStockReturnInputSchema.parse({
    ...request,
    lines: [
      { borrowingLineId, quantity: 2, condition: "GOOD", needsCare: true },
      { borrowingLineId, quantity: 3, condition: "GOOD" },
    ],
  });

  expect(result.lines).toEqual([
    { borrowingLineId, quantity: 2, condition: "GOOD", needsCare: true },
    { borrowingLineId, quantity: 3, condition: "GOOD", needsCare: false },
  ]);
});

it.each([0, -1, 1.5])("rejects invalid return quantity %s", (quantity) => {
  const result = receiveStockReturnInputSchema.safeParse({
    ...request,
    lines: [{ borrowingLineId, quantity, condition: "GOOD" }],
  });

  expect(result.success).toBe(false);
});
