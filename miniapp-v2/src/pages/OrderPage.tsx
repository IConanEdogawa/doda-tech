import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { action as runAction, api, newRequestId } from "../api";
import { ActionSheet } from "../components/ActionSheet";
import { PageHead } from "../components/PageHead";
import { Button } from "../components/ui";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { formatDate, messageOf, safeWon } from "../format";
import { companyName, paramsOf, type OrderFinance, type OrderItem } from "../goods/api-types";
import "../goods.css";
import { useSession } from "../session";

type Status =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; order: OrderItem | null; finance: OrderFinance | null };

/** Order card: parameters plus the order_finance block. Read-only (step 2a). */
export function OrderPage() {
  const { lotId = "" } = useParams();
  const session = useSession();
  const [reload, setReload] = useState(0);
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const [action, setAction] = useState<"product" | "edit" | "cancel" | "refund" | null>(null);
  const [requestId, setRequestId] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setStatus({ kind: "loading" });
    void (async () => {
      try {
        const data = await api<unknown>("view", { view: "orders" });
        if (!Array.isArray(data)) throw new Error("Javob kutilgan ko‘rinishda emas.");
        const order = (data as OrderItem[]).find((item) => String(item.id) === lotId) ?? null;
        let finance: OrderFinance | null = null;
        if (order && typeof order.order_id === "number") {
          try {
            finance = await api<OrderFinance>("order_finance", { order: String(order.order_id) });
          } catch {
            finance = null; // No access or server error — the finance block stays hidden.
          }
        }
        if (!cancelled) setStatus({ kind: "ready", order, finance });
      } catch (error: unknown) {
        if (!cancelled) setStatus({ kind: "error", message: messageOf(error) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [lotId, reload]);

  if (status.kind === "loading") return <section className="section"><PageHead title="Xarid tafsilotlari" back="/tovarlar/orders" /><LoadingState /></section>;
  if (status.kind === "error") {
    return <section className="section"><PageHead title="Xarid tafsilotlari" back="/tovarlar/orders" /><ErrorState message={status.message} onRetry={() => setReload((value) => value + 1)} /></section>;
  }

  const { order, finance } = status;
  if (!order) return <section className="section"><PageHead title="Xarid tafsilotlari" back="/tovarlar/orders" /><EmptyState title="Buyurtma topilmadi." /></section>;

  const params = paramsOf(order);
  const hasFinance = typeof order.order_id === "number" && Boolean(order.version) && Boolean(finance?.version);
  const can = (right: string) =>
    session.role === "admin" || session.role === "business" || session.rights.includes(right);

  const openAction = (next: "product" | "edit" | "cancel" | "refund") => {
    setRequestId(newRequestId());
    setActionError(null);
    setAction(next);
  };

  const submitAction = async (values: Record<string, string>) => {
    if (!action) return;
    let cmd = "";
    let args: unknown[] = [];
    if (action === "product") {
      cmd = "edit_product";
      args = [order.id, order.version, values.model, values.cpu, values.gpu, values.ram, values.ssd, values.display, values.os, values.color];
    } else if (action === "edit" && hasFinance) {
      cmd = "finance_edit_order";
      args = [order.order_id, finance?.version, Number(values.total), Number(values.qty), values.reason];
    } else if (action === "cancel" && hasFinance) {
      cmd = "finance_cancel_order";
      args = [order.order_id, finance?.version, values.reason];
    } else if (action === "refund" && hasFinance) {
      cmd = "finance_refund_order";
      args = [order.order_id, finance?.version, Number(values.amount), values.date, values.note];
    } else {
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      await runAction(cmd, args, requestId);
      setAction(null);
      setReload((value) => value + 1);
      showOrderToast("✓ Saqlandi");
    } catch (error: unknown) {
      setActionError(messageOf(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="section">
      <PageHead title="Xarid tafsilotlari" back="/tovarlar/orders" />
      <div className="card goods-order">
        <strong className="row-title">{order.model}</strong>
        {params ? <span className="row-sub">{params}</span> : null}
        {order.canceled > 0 ? (
          <span className="card-chips">
            <span className="chip chip-danger">Bekor qilingan</span>
          </span>
        ) : null}
        <dl className="goods-facts">
          <div className="goods-fact">
            <dt>Buyurtma</dt>
            <dd>#{order.number}</dd>
          </div>
          <div className="goods-fact">
            <dt>Kompaniya</dt>
            <dd>{companyName(order)}</dd>
          </div>
          <div className="goods-fact">
            <dt>Do‘kon</dt>
            <dd>{order.store}</dd>
          </div>
          <div className="goods-fact">
            <dt>Sana</dt>
            <dd>{formatDate(order.dt)}</dd>
          </div>
          <div className="goods-fact">
            <dt>Soni</dt>
            <dd>{order.qty} dona</dd>
          </div>
        </dl>
      </div>
      {finance ? (
        <div className="card goods-order goods-finance-card">
          <h3 className="goods-subtitle">Moliya</h3>
          <dl className="goods-facts">
            <div className="goods-fact">
              <dt>Karta to‘lovi</dt>
              <dd>{safeWon(finance.charge) ?? ""}</dd>
            </div>
            <div className="goods-fact">
              <dt>Qaytgan</dt>
              <dd>{safeWon(finance.refunded) ?? ""}</dd>
            </div>
          </dl>
        </div>
      ) : null}
      <div className="goods-actions goods-order-actions">
        {can("product_edit") ? (
          <Button variant="tinted" onClick={() => openAction("product")}>Model va parametrlarni tahrirlash</Button>
        ) : null}
        {hasFinance && can("order_finance") && finance?.can_edit ? (
          <Button variant="tinted" onClick={() => openAction("edit")}>Xarid narxi / sonini tuzatish</Button>
        ) : null}
        {hasFinance && can("order_finance") && finance?.can_cancel ? (
          <Button variant="tinted" onClick={() => openAction("cancel")}>Butun buyurtmani bekor qilish</Button>
        ) : null}
        {hasFinance && can("order_finance") && finance?.can_refund ? (
          <Button variant="tinted" onClick={() => openAction("refund")}>Tasdiqlangan karta refundi</Button>
        ) : null}
      </div>
      <ActionSheet
        open={action === "product"}
        title="Model va parametrlarni tahrirlash"
        fields={[
          { name: "model", label: "Model", value: order.model },
          { name: "cpu", label: "CPU", value: order.cpu },
          { name: "gpu", label: "GPU", value: order.gpu },
          { name: "ram", label: "RAM", value: order.ram },
          { name: "ssd", label: "SSD", value: order.ssd },
          { name: "display", label: "Displey", value: order.display },
          { name: "os", label: "OS", value: order.os },
          { name: "color", label: "Rang", value: order.color },
        ]}
        busy={busy}
        error={actionError}
        onClose={() => setAction(null)}
        onSubmit={(values) => void submitAction(values)}
      />
      <ActionSheet
        open={action === "edit"}
        title="Xarid narxi / sonini tuzatish"
        fields={[
          { name: "total", label: "Jami KRW", type: "number", value: typeof order.cost === "number" && Number.isFinite(order.cost) ? order.cost : 0 },
          { name: "qty", label: "Soni", type: "number", value: order.qty },
          { name: "reason", label: "Sabab" },
        ]}
        busy={busy}
        error={actionError}
        onClose={() => setAction(null)}
        onSubmit={(values) => void submitAction(values)}
      />
      <ActionSheet
        open={action === "cancel"}
        title="Buyurtmani bekor qilish"
        submitLabel="Bekor qilish"
        hint="Bu amalni qaytarib bo‘lmaydi."
        fields={[{ name: "reason", label: "Sabab" }]}
        busy={busy}
        error={actionError}
        onClose={() => setAction(null)}
        onSubmit={(values) => void submitAction(values)}
      />
      <ActionSheet
        open={action === "refund"}
        title="Tasdiqlangan karta refundi"
        submitLabel="Refund"
        hint={`Refund — faqat bankda haqiqatan qaytgan pul. Maksimal: ${finance?.remaining_refund ?? 0} KRW.`}
        fields={[
          { name: "amount", label: "Refund KRW", type: "number" },
          { name: "date", label: "Sana", placeholder: "YYYY-MM-DD" },
          { name: "note", label: "Bank tasdig‘i / izoh" },
        ]}
        busy={busy}
        error={actionError}
        onClose={() => setAction(null)}
        onSubmit={(values) => {
          const amount = Number(values.amount);
          if (Number.isFinite(amount) && finance && amount > finance.remaining_refund) {
            setActionError(`Maksimal refund: ${finance.remaining_refund} KRW.`);
            return;
          }
          void submitAction(values);
        }}
      />
    </section>
  );
}

function showOrderToast(text: string): void {
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = text;
  document.body.appendChild(toast);
  window.setTimeout(() => toast.remove(), 2400);
}
