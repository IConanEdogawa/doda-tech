import { useEffect, useState, type ReactNode } from "react";

import { FormSheet } from "../components/FormSheet";
import { Button } from "../components/ui";

export type SheetOption = { value: string; label: string };

export type SheetField = {
  name: string;
  label: string;
  type?: "text" | "number" | "date" | "select";
  value?: string | number;
  placeholder?: string;
  options?: SheetOption[];
  optional?: boolean;
};

export type SheetValues = Record<string, string>;

/** Bottom sheet with text, number, date and select fields. Returns true from onSubmit to close. */
export function SheetForm({
  open,
  title,
  submitLabel = "Saqlash",
  fields,
  hint,
  busy,
  error,
  onClose,
  onSubmit,
  onDelete,
  deleteText,
}: {
  open: boolean;
  title: string;
  submitLabel?: string;
  fields: SheetField[];
  hint?: ReactNode;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (values: SheetValues) => void;
  /** Optional O‘chirish with a second-tap confirmation. */
  onDelete?: () => void;
  deleteText?: string;
}) {
  const [values, setValues] = useState<SheetValues>({});
  const [localError, setLocalError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setConfirmDelete(false);
  }, [open]);
  const signature = JSON.stringify(fields.map((field) => [field.name, field.value ?? "", field.options?.[0]?.value ?? ""]));

  useEffect(() => {
    if (!open) return;
    setLocalError(null);
    setValues(Object.fromEntries(fields.map((field) => [
      field.name,
      field.value != null ? String(field.value) : field.type === "select" ? field.options?.[0]?.value ?? "" : "",
    ])));
    // Reset only when the sheet opens or its field set changes, not on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, signature]);

  const submit = () => {
    const missing = fields.find((field) => !field.optional && !(values[field.name] ?? "").trim());
    if (missing) {
      setLocalError("Hamma maydonni to‘ldiring.");
      return;
    }
    setLocalError(null);
    onSubmit(Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()])));
  };

  return (
    <FormSheet open={open} title={title} submitLabel={submitLabel} busy={busy} onClose={onClose} onSubmit={submit}>
      {hint ? <p className="sheet-hint">{hint}</p> : null}
      {fields.map((field) =>
        field.type === "select" ? (
          <label key={field.name} className="field">
            <span className="field-label">{field.label}</span>
            <select
              className="input"
              name={field.name}
              value={values[field.name] ?? ""}
              onChange={(event) => setValues((current) => ({ ...current, [field.name]: event.target.value }))}
            >
              {(field.options ?? []).map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
        ) : (
          <label key={field.name} className="field">
            <span className="field-label">{field.label}</span>
            <input
              className="input"
              name={field.name}
              type={field.type ?? "text"}
              inputMode={field.type === "number" ? "decimal" : undefined}
              value={values[field.name] ?? ""}
              placeholder={field.placeholder}
              onChange={(event) => setValues((current) => ({ ...current, [field.name]: event.target.value }))}
            />
          </label>
        ),
      )}
      {localError || error ? <p className="field-error" role="alert">{localError ?? error}</p> : null}
      {onDelete ? (
        <div className="sheet-delete">
          {confirmDelete ? (
            <>
              <p className="sheet-hint">{deleteText ?? "Rostdan ham o‘chirilsinmi? Bu amalni qaytarib bo‘lmaydi."}</p>
              <div className="goods-actions">
                <Button variant="tinted" disabled={busy} onClick={() => setConfirmDelete(false)}>Bekor qilish</Button>
                <Button className="btn-danger" disabled={busy} onClick={onDelete}>Ha, o‘chirish</Button>
              </div>
            </>
          ) : (
            <Button variant="plain" className="btn-danger-text" disabled={busy} onClick={() => setConfirmDelete(true)}>
              O‘chirish
            </Button>
          )}
        </div>
      ) : null}
    </FormSheet>
  );
}

export type Rec = Record<string, unknown>;

export function isRec(value: unknown): value is Rec {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function recs(value: unknown): Rec[] {
  return Array.isArray(value) ? value.filter(isRec) : [];
}

export function num(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return 0;
}

export function str(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
}

export function idText(value: unknown): string {
  return typeof value === "number" || typeof value === "string" ? String(value) : "";
}

/** USD dollars typed by the user -> "12.50" for the backend, or null if not a positive number. */
export function dollars(value: string): string | null {
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) && parsed > 0 ? parsed.toFixed(2) : null;
}

export function today(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate());
}

export function specsOf(row: Rec): string {
  return ["cpu", "gpu", "ram", "ssd", "display", "os", "color"].map((key) => str(row[key])).filter(Boolean).join(" · ");
}

export function showToast(text: string): void {
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = text;
  document.body.appendChild(toast);
  window.setTimeout(() => toast.remove(), 2400);
}
