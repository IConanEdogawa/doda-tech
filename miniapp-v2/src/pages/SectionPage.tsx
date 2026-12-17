import { Navigate, useNavigate } from "react-router-dom";

import { featurePath, featuresFor, tabById, visibleTabs, type TabId } from "../catalog";
import { FeatureIcon } from "../components/Icons";
import { EmptyState } from "../components/States";
import { SummaryCards } from "../components/SummaryCards";
import { useSession } from "../session";
import "../home.css";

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
      {/* Renders only on the role's landing tab (manager, analytics have no home). */}
      <SummaryCards />
      <section className="section">
        <h2 className="section-title">{tabById(tab).label}</h2>
        <ul className="list">
          {items.map((feature) => (
            <li key={feature.id}>
              <button type="button" className="row-card" onClick={() => navigate(featurePath(feature))}>
                <span className="row-ico" aria-hidden="true">
                  <FeatureIcon id={feature.id} />
                </span>
                <span className="row-body">
                  <span className="row-title">{feature.title}</span>
                </span>
                <svg className="row-chev" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M9 6l6 6-6 6" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
