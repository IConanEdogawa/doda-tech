import { useEffect, useState } from "react";

import { action as runAction, api, newRequestId } from "../api";
import { ActionSheet } from "../components/ActionSheet";
import { PageHead } from "../components/PageHead";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { Button } from "../components/ui";
import { messageOf } from "../format";
import { useSession } from "../session";

type AddressRow = {
  id: number;
  label: string;
  address: string;
  postcode: string;
  note: string;
};

export function AddressesPage() {
  const session = useSession();
  const canEdit =
    session.role === "admin" ||
    session.role === "business" ||
    session.rights.includes("pickup") ||
    session.rights.includes("stock") ||
    session.rights.includes("pick");
  const [rows, setRows] = useState<AddressRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [mode, setMode] = useState<"add" | "edit" | null>(null);
  const [current, setCurrent] = useState<AddressRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState("");

  useEffect(() => {
    let cancelled = false;
    setRows(null);
    setError(null);
    api<unknown>("view", { view: "stock_addresses" })
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data) ? data : [];
        setRows(
          list
            .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
            .map((item) => ({
              id: Number(item.id ?? 0),
              label: String(item.label ?? ""),
              address: String(item.address ?? ""),
              postcode: String(item.postcode ?? ""),
              note: String(item.note ?? ""),
            }))
            .filter((item) => item.id && item.address),
        );
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(messageOf(loadError));
      });
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const openAdd = () => {
    setCurrent(null);
    setFormError(null);
    setRequestId(newRequestId());
    setMode("add");
  };

  const openEdit = (row: AddressRow) => {
    setCurrent(row);
    setFormError(null);
    setRequestId(newRequestId());
    setMode("edit");
  };

  const submit = async (values: Record<string, string>) => {
    setBusy(true);
    setFormError(null);
    try {
      if (mode === "edit" && current) {
        await runAction("stock_address_edit", [current.id, values.label, values.address, values.postcode, values.note], requestId);
      } else {
        await runAction("stock_address_add", [values.label, values.address, values.postcode, values.note], requestId);
      }
      setMode(null);
      setReload((value) => value + 1);
    } catch (actionError: unknown) {
      setFormError(messageOf(actionError));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (row: AddressRow) => {
    setBusy(true);
    setError(null);
    try {
      await runAction("stock_address_delete", [row.id], newRequestId());
      setReload((value) => value + 1);
    } catch (actionError: unknown) {
      setError(messageOf(actionError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="section">
      <PageHead title="Ombor manzillari" back />
      <p className="row-sub">Saqlangan to‘liq manzillar chekdagi niqoblangan manzil bilan solishtiriladi.</p>
      {canEdit ? (
        <div className="goods-actions">
          <Button onClick={openAdd}>+ Manzil qo‘shish</Button>
        </div>
      ) : null}
      {error ? <ErrorState message={error} onRetry={() => setReload((value) => value + 1)} /> : null}
      {rows === null && !error ? <LoadingState /> : null}
      {rows && rows.length === 0 ? <EmptyState title="Hozircha saqlangan manzil yo‘q." /> : null}
      {rows && rows.length > 0 ? (
        <ul className="list">
          {rows.map((row) => (
            <li key={row.id}>
              <div className="card">
                <strong>{row.label || "Ombor manzili"}</strong>
                <span className="row-sub">{row.address}</span>
                {row.postcode ? <span className="row-sub">Indeks: {row.postcode}</span> : null}
                {row.note ? <span className="row-sub">{row.note}</span> : null}
                {canEdit ? (
                  <div className="goods-actions">
                    <Button variant="tinted" size="m" onClick={() => openEdit(row)}>
                      Tahrirlash
                    </Button>
                    <Button variant="plain" size="m" disabled={busy} onClick={() => void remove(row)}>
                      O‘chirish
                    </Button>
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <ActionSheet
        open={mode !== null}
        title={mode === "edit" ? "Manzilni tahrirlash" : "Yangi manzil"}
        submitLabel="Saqlash"
        busy={busy}
        error={formError}
        fields={[
          { name: "label", label: "Nomi", value: current?.label ?? "" },
          { name: "address", label: "To‘liq manzil", value: current?.address ?? "" },
          { name: "postcode", label: "Pochta indeksi", value: current?.postcode ?? "" },
          { name: "note", label: "Izoh", value: current?.note ?? "" },
        ]}
        onClose={() => setMode(null)}
        onSubmit={(values) => void submit(values)}
      />
    </section>
  );
}
