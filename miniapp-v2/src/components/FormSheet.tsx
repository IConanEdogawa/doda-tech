import { useCallback, useEffect, useRef, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { devAuth } from "../env";
import { useMainButton } from "./MainButton";
import { Button } from "./ui";

type FormSheetProps = {
  open: boolean;
  title: string;
  submitLabel?: string;
  busy?: boolean;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
};

/**
 * Bottom sheet for later forms. Saqlash is the Telegram MainButton.
 * The in-sheet button is only for the localhost mock, where the native button is not painted.
 */
export function FormSheet({
  open,
  title,
  submitLabel = "Saqlash",
  busy = false,
  onClose,
  onSubmit,
  children,
}: FormSheetProps) {
  const dialog = useRef<HTMLDivElement>(null);
  const dev = import.meta.env.VITE_DODA_DEV === "1" && devAuth();

  const submit = useCallback(() => {
    if (!busy) onSubmit();
  }, [busy, onSubmit]);
  useMainButton({
    text: submitLabel,
    visible: open,
    enabled: !busy,
    loading: busy,
    onClick: submit,
  });

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open, busy, onClose]);

  function onFormSubmit(event: FormEvent) {
    event.preventDefault();
    submit();
  }

  if (!open) return null;

  return createPortal(
    <div className="sheet-root">
      <div
        className="sheet-backdrop"
        onClick={() => {
          if (!busy) onClose();
        }}
      />
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={dialog}>
        <div className="sheet-grip" aria-hidden="true" />
        <div className="sheet-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Yopish" disabled={busy} onClick={onClose}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <form className={dev ? "sheet-form" : "sheet-form native-main"} onSubmit={onFormSubmit}>
          {children}
          {dev ? (
            <Button type="submit" stretched size="l" loading={busy}>
              {submitLabel}
            </Button>
          ) : null}
        </form>
      </div>
    </div>,
    document.body,
  );
}
