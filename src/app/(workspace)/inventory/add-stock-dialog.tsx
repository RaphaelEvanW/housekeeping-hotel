"use client";

import { createContext, useContext, type ReactNode } from "react";
import { z } from "zod";

import { FieldError } from "@/components/field-error";
import {
  WorkspaceFieldIssue,
  WorkspaceInput,
  WorkspaceOperationDialog,
  workspaceInputClass,
} from "@/components/workspace-operation-dialog";
import { prepareStockReceiptUpload } from "@/lib/stock-receipt-upload";
import { receiveStockInputSchema } from "@/server/receive-stock-input";
import { UnitPhotoField } from "./unit-photo-field";

type Item = { id: string; name: string };
type StockContextValue = {
  enabled: boolean;
  locations: { id: string; name: string }[];
};

const StockContext = createContext<StockContextValue | null>(null);
const receiptSchema = z.object({
  id: z.string().uuid(),
  replayed: z.boolean(),
});
const failureSchema = z.object({
  error: z.string(),
  message: z.string().optional(),
});

export function StockRegistrationProvider({
  children,
  enabled,
  locations,
}: StockContextValue & { children: ReactNode }) {
  return (
    <StockContext.Provider value={{ enabled, locations }}>
      {children}
    </StockContext.Provider>
  );
}

export function AddStockButton({
  item,
  labelled = false,
  compact = false,
}: {
  item: Item;
  labelled?: boolean;
  compact?: boolean;
}) {
  const context = useContext(StockContext);
  if (!context) {
    throw new Error("AddStockButton requires StockRegistrationProvider");
  }
  if (!context.enabled) return null;

  const { locations } = context;

  return (
    <WorkspaceOperationDialog
      title="Tambah stok"
      trigger="Tambah stok"
      description={`Tambahkan stok ${item.name}. Jumlah dan foto dicatat dalam satu transaksi penerimaan.`}
      triggerClassName={`ws-button-secondary shrink-0 ${
        labelled ? "w-full" : ""
      } ${compact ? "px-2.5! text-xs!" : ""}`}
      build={async (data, id) => {
        const parsed = receiveStockInputSchema.safeParse({
          requestId: crypto.randomUUID(),
          itemId: item.id,
          initialLocationId: String(data.get("initialLocationId") ?? ""),
          quantity: Number(data.get("quantity")),
        });

        if (!parsed.success) {
          const field = parsed.error.issues[0]?.path[0];
          throw new WorkspaceFieldIssue(
            `${id}-${field === "quantity" ? "quantity" : "location"}`,
            field === "quantity"
              ? "Masukkan jumlah bulat antara 1 dan 100."
              : "Pilih lokasi penerimaan.",
          );
        }

        const photos = data.getAll("photo-0").filter(
          (value): value is File => value instanceof File && value.size > 0,
        );
        const upload = await prepareStockReceiptUpload(parsed.data, photos);

        return {
          url: "/api/stock-receipts",
          body: upload.body,
          contentType: upload.contentType,
          acceptCreated: true,
          confirm: (body) => {
            const receipt = receiptSchema.safeParse(body);
            return receipt.success && receipt.data.id === parsed.data.requestId;
          },
        };
      }}
      parseFailure={(body, status) => {
        const parsed = failureSchema.safeParse(body);
        if (!parsed.success || status < 400 || status >= 500) return null;

        const known = [
          "PHOTOS_REQUIRED",
          "INVALID_PHOTO",
          "INVALID_INPUT",
          "PAYLOAD_TOO_LARGE",
          "ITEM_UNAVAILABLE",
          "LOCATION_UNAVAILABLE",
          "FORBIDDEN_ORIGIN",
          "UNSUPPORTED_MEDIA_TYPE",
        ];

        // Keep the existing attempt locked when its identity is in conflict.
        if (parsed.data.error === "REQUEST_CONFLICT") {
          return { ...parsed.data, error: "RETRY_REQUIRED" };
        }

        if (status === 401 || status === 403 || known.includes(parsed.data.error)) {
          return parsed.data;
        }
        return null;
      }}
    >
      {({ id, errors }) => (
        <>
          <WorkspaceInput
            id={`${id}-quantity`}
            name="quantity"
            label="Jumlah"
            type="number"
            inputMode="numeric"
            min={1}
            max={100}
            step={1}
            defaultValue={1}
            required
            error={errors[`${id}-quantity`]}
          />

          <div>
            <label
              htmlFor={`${id}-location`}
              className="block text-sm font-medium text-ws-strong"
            >
              Lokasi penerimaan <span aria-hidden="true">*</span>
            </label>
            <select
              id={`${id}-location`}
              name="initialLocationId"
              required
              defaultValue=""
              className={workspaceInputClass}
              aria-invalid={Boolean(errors[`${id}-location`])}
              aria-describedby={`${id}-location-help ${id}-location-error`}
            >
              <option value="">Pilih lokasi penerimaan</option>
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name}
                </option>
              ))}
            </select>
            <p id={`${id}-location-help`} className="mt-2 text-xs">
              Berlaku untuk seluruh jumlah yang ditambahkan.
            </p>
            <FieldError
              id={`${id}-location-error`}
              message={errors[`${id}-location`]}
            />
            {locations.length === 0 ? (
              <p role="alert" className="mt-2 text-sm text-ws-danger">
                Belum ada lokasi penerimaan aktif. Hubungi pengelola.
              </p>
            ) : null}
          </div>

          <UnitPhotoField
            index={0}
            purpose="stockReceipt"
            required
            error={errors["stockReceipt-unit-photo-0"]}
          />
        </>
      )}
    </WorkspaceOperationDialog>
  );
}
