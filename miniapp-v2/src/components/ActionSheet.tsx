import { useEffect, useState, type ReactNode } from "react";

import { Field } from "./ui";
import { FormSheet } from "./FormSheet";

export type ActionField = {
  name: string;
  label: string;
  type?: "text" | "number";
  value?: string | number;
  placeholder?: string;
};

export function ActionSheet({
  open,
  title,
  submitLabel = "Saqlash",
  fields = [],
  hint,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  open: boolean;
  title: string;
  submitLabel?: string;
  fields?: ActionField[];
  hint?: ReactNode;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (values: Record<string, string>) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setValues(
      Object.fromEntries(fields.map((field) => [field.name, String(field.value ?? "")]))
    );
  }, [open, fields]);

  return (
    <FormSheet
      open={open}
      title={title}
      submitLabel={submitLabel}
      busy={busy}
      onClose={onClose}
      onSubmit={() => onSubmit(values)}
    >
      {hint ? <p className="sheet-hint">{hint}</p> : null}
      {fields.map((field) => (
        <Field
          key={field.name}
          label={field.label}
          name={field.name}
          type={field.type ?? "text"}
          value={values[field.name] ?? ""}
          placeholder={field.placeholder}
          onChange={(event) =>
            setValues((current) => ({ ...current, [field.name]: event.target.value }))
          }
        />
      ))}
      {error ? <p className="field-error" role="alert">{error}</p> : null}
    </FormSheet>
  );
}
