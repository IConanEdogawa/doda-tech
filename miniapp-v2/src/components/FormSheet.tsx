import { Button, Modal } from "@telegram-apps/telegram-ui";
import { useCallback, type FormEvent, type ReactNode } from "react";

import { devAuth } from "../env";
import { useMainButton } from "./MainButton";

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

  function onFormSubmit(event: FormEvent) {
    event.preventDefault();
    submit();
  }

  return (
    <Modal
      open={open}
      dismissible={!busy}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      header={<Modal.Header>{title}</Modal.Header>}
      aria-label={title}
    >
      <form className="sheet-form" onSubmit={onFormSubmit}>
        {children}
        {import.meta.env.VITE_DODA_DEV === "1" && devAuth() ? (
          <Button type="submit" stretched size="l" mode="filled" loading={busy} disabled={busy}>
            {submitLabel}
          </Button>
        ) : null}
      </form>
    </Modal>
  );
}
