import { useCallback, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { canSee } from "../access";
import { findFeature, tabById, type TabId } from "../catalog";
import { FormSheet } from "../components/FormSheet";
import { EmptyState } from "../components/States";
import { Button, Field } from "../components/ui";
import { useSession } from "../session";

export function FeaturePage({ tab }: { tab: TabId }) {
  const session = useSession();
  const { featureId = "" } = useParams();
  const feature = findFeature(tab, featureId);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [closed, setClosed] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const saveSample = useCallback(() => {
    setOpen(false);
    setClosed(true);
  }, []);

  if (!feature || !canSee(session, feature.audience)) {
    return <EmptyState title="Bu bo‘limga ruxsat yo‘q." />;
  }

  return (
    <section className="section">
      <h2 className="section-title">{feature.title}</h2>
      <div className="card stack">
        <p>{feature.summary}</p>
        <p className="muted">Eski funksiyalar: {feature.legacy}</p>
        <p className="muted">Bu ekran keyingi qadamda ulanadi.</p>
        <Button variant="tinted" size="m" stretched onClick={() => setOpen(true)}>
          Forma namunasi
        </Button>
        {closed ? <p className="notice">Namuna yopildi. Hech narsa saqlanmadi.</p> : null}
      </div>
      <p className="section-foot">
        <Link to={tabById(tab).path} className="text-link">
          {tabById(tab).label}
        </Link>
      </p>
      <FormSheet open={open} title="Forma namunasi" onClose={close} onSubmit={saveSample}>
        <p className="muted">Bu namuna. Ma’lumot yuborilmaydi.</p>
        <Field label="Izoh" value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} />
      </FormSheet>
    </section>
  );
}
