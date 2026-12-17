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
      <section className="section">
        <h2 className="section-title">{tabById(tab).label}</h2>
        <ul className="list">
          {items.map((feature) => (
            <li key={feature.id}>
              <button type="button" className="row-card" onClick={() => navigate(featurePath(feature))}>
                <span className="row-ico" aria-hidden="true">
                  {Array.from(feature.title)[0]}
                </span>
                <span className="row-body">
                  <span className="row-title">{feature.title}</span>
                  <span className="row-sub">Keyingi qadam</span>
                </span>
                <svg className="row-chev" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M9 6l6 6-6 6" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
        <p className="section-foot">Bu ro‘yxat keyingi qadamda ekranlarga aylanadi.</p>
      </section>
    </>
  );
}
