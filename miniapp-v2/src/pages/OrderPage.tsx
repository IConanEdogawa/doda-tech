import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { api } from "../api";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { messageOf, won } from "../format";
import { paramsOf, type OrderFinance, type OrderItem } from "../goods/api-types";
import "../goods.css";

type Status =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; order: OrderItem | null; finance: OrderFinance | null };

/** Order card: parameters plus the order_finance block. Read-only (step 2a). */
export function OrderPage() {
  const { lotId = "" } = useParams();
  const [reload, setReload] = useState(0);
  const [status, setStatus] = useState<Status>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    setStatus({ kind: "loading" });
    void (async () => {
      try {
        const data = await api<unknown>("view", { view: "orders" });
        if (!Array.isArray(data)) throw new Error("Javob kutilgan ko‘rinishda emas.");
        const order = (data as OrderItem[]).find((item) => String(item.id) === lotId) ?? null;
        let finance: OrderFinance | null = null;
        if (order) {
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

  if (status.kind === "loading") return <LoadingState />;
  if (status.kind === "error") {
    return <ErrorState message={status.message} onRetry={() => setReload((value) => value + 1)} />;
  }

  const { order, finance } = status;
  if (!order) return <EmptyState title="Buyurtma topilmadi." />;

  const params = paramsOf(order);
  return (
    <section className="section">
      <p className="goods-back">
        <Link to="/tovarlar/orders" className="text-link">
          ‹ Orqaga
        </Link>
      </p>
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
            <dd>{order.company_name}</dd>
          </div>
          <div className="goods-fact">
            <dt>Do‘kon</dt>
            <dd>{order.store}</dd>
          </div>
          <div className="goods-fact">
            <dt>Sana</dt>
            <dd>{order.dt}</dd>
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
              <dd>{won(finance.charge)}</dd>
            </div>
            <div className="goods-fact">
              <dt>Qaytgan</dt>
              <dd>{won(finance.refunded)}</dd>
            </div>
          </dl>
        </div>
      ) : null}
    </section>
  );
}
