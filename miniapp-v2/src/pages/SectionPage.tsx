import { Cell, Section } from "@telegram-apps/telegram-ui";
import { Navigate, useNavigate } from "react-router-dom";

import { featurePath, featuresFor, tabById, visibleTabs, type TabId } from "../catalog";
import { ProofCard } from "../components/ProofCard";
import { EmptyState } from "../components/States";
import { useSession } from "../session";

export function SectionPage({ tab }: { tab: TabId }) {
  const session = useSession();
  const navigate = useNavigate();
  const items = featuresFor(tab, session);
  if (items.length === 0) {
    const next = visibleTabs(session)[0];
    return next ? <Navigate to={next.path} replace /> : <EmptyState title="Bu bo‘limga ruxsat yo‘q." />;
  }
  return (
    <>
      <ProofCard />
      <Section header={tabById(tab).label} footer="Bu ro‘yxat keyingi qadamda ekranlarga aylanadi.">
        {items.map((feature) => (
          <Cell
            key={feature.id}
            subtitle="Keyingi qadam"
            multiline
            onClick={() => navigate(featurePath(feature))}
          >
            {feature.title}
          </Cell>
        ))}
      </Section>
    </>
  );
}
