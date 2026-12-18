import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { retirementPhotoIds, retireUnitInputSchema } from "../../src/server/retire-unit-input";

function input() {
  return {
    requestId: randomUUID(),
    unitId: randomUUID(),
    expectedUpdatedAt: "2026-10-29T09:00:00+07:00",
    notes: "  Tidak digunakan lagi untuk operasional.  ",
  };
}

it("allows retirement without photos and normalizes metadata", () => {
  expect(retireUnitInputSchema.parse(input())).toMatchObject({
    notes: "Tidak digunakan lagi untuk operasional.",
    expectedUpdatedAt: "2026-10-29T02:00:00.000Z",
    evidencePhotoIds: [],
  });
});

it("preserves selected evidence order", () => {
  const evidencePhotoIds = [randomUUID(), randomUUID()];
  expect(retireUnitInputSchema.parse({ ...input(), evidencePhotoIds }).evidencePhotoIds)
    .toEqual(evidencePhotoIds);
});

it("rejects duplicate evidence and empty reasons", () => {
  const photoId = randomUUID();
  expect(retireUnitInputSchema.safeParse({
    ...input(),
    evidencePhotoIds: [photoId, photoId],
  }).success).toBe(false);
  expect(retireUnitInputSchema.safeParse({ ...input(), notes: "   " }).success).toBe(false);
});

it("does not read malformed historical photo references", () => {
  expect(retirementPhotoIds(null)).toEqual([]);
  expect(retirementPhotoIds({ evidencePhotoIds: ["invalid"] })).toEqual([]);
});
