import { PageHead } from "../components/PageHead";
import { Link, useParams } from "react-router-dom";

import { canSee } from "../access";
import { findFeature, tabById, type TabId } from "../catalog";
import { EmptyState } from "../components/States";
import { useSession } from "../session";

export function FeaturePage({ tab }: { tab: TabId }) {
  const session = useSession();
  const { featureId = "" } = useParams();
  const feature = findFeature(tab, featureId);

  if (!feature || !canSee(session, feature.audience)) {
    return (
      <section className="section">
        <PageHead title="Bo‘lim" back={tabById(tab).path} />
        <EmptyState title="Bu bo‘limga ruxsat yo‘q." />
      </section>
    );
  }

  return (
    <section className="section">
      <PageHead title={feature.title} back={tabById(tab).path} />
      <EmptyState title="Bu bo‘lim tez orada tayyor bo‘ladi." />
      <p className="section-foot">
        <Link to={tabById(tab).path} className="text-link">
          {tabById(tab).label}
        </Link>
      </p>
    </section>
  );
}
