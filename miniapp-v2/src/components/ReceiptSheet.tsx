import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { api } from "../api";
import { lockBodyScroll } from "../bodyLock";
import { messageOf } from "../format";
import { Button } from "./ui";

export type ReceiptRef = { batch?: number | string; sale?: number | string };

function body(target: ReceiptRef): Record<string, unknown> {
  return target.batch != null && target.batch !== "" ? { batch: Number(target.batch) } : { sale: Number(target.sale) };
}

/** Small button that opens the sale receipt image (can be re-opened later from the customer history). */
export function ReceiptButton({ target, label = "Chekni ko‘rish", variant = "tinted" }: {
  target: ReceiptRef;
  label?: string;
  variant?: "filled" | "tinted" | "plain";
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} size="s" onClick={() => setOpen(true)}>{label}</Button>
      {open ? <ReceiptSheet target={target} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

export function ReceiptSheet({ target, onClose }: { target: ReceiptRef; onClose: () => void }) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [excelBusy, setExcelBusy] = useState(false);

  useEffect(() => lockBodyScroll(), []);

  useEffect(() => {
    let cancelled = false;
    api<{ png: string }>("sale_receipt", body(target))
      .then((data) => { if (!cancelled) setSrc("data:image/png;base64," + data.png); })
      .catch((err: unknown) => { if (!cancelled) setError(messageOf(err)); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const send = async () => {
    setSending(true);
    setNote(null);
    try {
      await api("sale_receipt_send", body(target));
      setNote("✓ Chek botga yuborildi. Uni mijozga yuborishingiz mumkin.");
    } catch (err: unknown) {
      setNote(messageOf(err));
    } finally {
      setSending(false);
    }
  };

  // Excel receipt: sent to the user's own bot chat, where it can be opened or forwarded.
  const sendExcel = async () => {
    setExcelBusy(true);
    setNote(null);
    try {
      await api("sale_receipt_send", { ...body(target), format: "xlsx" });
      setNote("✓ Excel chek botga yuborildi. Uni ochishingiz yoki mijozga yuborishingiz mumkin.");
    } catch (err: unknown) {
      setNote(messageOf(err));
    } finally {
      setExcelBusy(false);
    }
  };

  const downloadExcel = async () => {
    setExcelBusy(true);
    setNote(null);
    try {
      const data = await api<{ xlsx: string; number: string }>("sale_receipt", { ...body(target), format: "xlsx" });
      const bytes = Uint8Array.from(atob(data.xlsx), (ch) => ch.charCodeAt(0));
      const url = URL.createObjectURL(
        new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = "DODA-chek-" + data.number + ".xlsx";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (err: unknown) {
      setNote(messageOf(err));
    } finally {
      setExcelBusy(false);
    }
  };

  return createPortal(
    <div className="sheet-root">
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="sheet receipt-sheet" role="dialog" aria-modal="true" aria-label="Sotuv cheki" onClick={(e) => e.stopPropagation()}>
        <strong>Sotuv cheki</strong>
        {error ? <span className="row-sub">{error}</span> : src ? (
          <img className="receipt-image" src={src} alt="Sotuv cheki" />
        ) : <span className="row-sub">Chek tayyorlanmoqda…</span>}
        {note ? <span className="row-sub">{note}</span> : null}
        <div className="goods-actions">
          <Button onClick={() => void send()} disabled={sending || !src}>Botga yuborish</Button>
          <Button variant="tinted" onClick={() => void sendExcel()} disabled={excelBusy}>Excel chekni botga yuborish</Button>
          <Button variant="tinted" onClick={() => void downloadExcel()} disabled={excelBusy}>Excel yuklab olish</Button>
          <Button variant="tinted" onClick={onClose}>Yopish</Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
