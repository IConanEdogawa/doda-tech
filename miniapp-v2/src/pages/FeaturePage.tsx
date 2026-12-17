import { Button, Input, Section, Text } from "@telegram-apps/telegram-ui";
import { useCallback, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { canSee } from "../access";
import { findFeature, tabById, type TabId } from "../catalog";
import { FormSheet } from "../components/FormSheet";
import { EmptyState } from "../components/States";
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
    <Section
      header={feature.title}
      footer={
        <Link to={tabById(tab).path} className="text-link">
          {tabById(tab).label}
        </Link>
      }
    >
      <Text>{feature.summary}</Text>
      <Text>Eski funksiyalar: {feature.legacy}</Text>
      <Text>Bu ekran keyingi qadamda ulanadi.</Text>
      <Button mode="bezeled" size="m" stretched type="button" onClick={() => setOpen(true)}>
        Forma namunasi
      </Button>
      {closed ? <Text>Namuna yopildi. Hech narsa saqlanmadi.</Text> : null}
      <FormSheet open={open} title="Forma namunasi" onClose={close} onSubmit={saveSample}>
        <Text>Bu namuna. Ma’lumot yuborilmaydi.</Text>
        <Input header="Izoh" value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} />
      </FormSheet>
    </Section>
  );
}
