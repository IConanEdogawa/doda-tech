import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { api, newRequestId } from "../api";
import { ROLE_LABEL, type Role } from "../access";
import { ActionSheet } from "../components/ActionSheet";
import { SearchBar } from "../components/SearchBar";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { Button } from "../components/ui";
import { messageOf } from "../format";
import { useSession } from "../session";
import { ReportPage } from "./ReportPage";
import "../more.css";

export function MorePage() {
  const session = useSession();
  const navigate = useNavigate();
  const { featureId } = useParams();
  if (featureId === "analytics") return <AnalyticsPage />;
  if (featureId === "staff" && (session.role === "admin" || session.role === "business")) return <StaffPage />;
  if (featureId === "excel" && (session.role === "admin" || session.role === "business")) return <ExcelPage />;
  if (featureId === "profile") return <ProfilePage />;
  if (featureId === "hisobot") return <ReportPage />;

  const items = [
    { id: "analytics", title: "Analitika", show: true },
    { id: "staff", title: "Xodimlar va ruxsatlar", show: session.role === "admin" || session.role === "business" },
    { id: "excel", title: "Excel", show: session.role === "admin" || session.role === "business" },
    { id: "hisobot", title: "Hisobot", show: true },
    { id: "profile", title: "Profil", show: true },
  ].filter((item) => item.show);
  return (
    <section className="section">
      <h2 className="section-title">Ko‘proq</h2>
      <ul className="list">
        {items.map((item) => (
          <li key={item.id}>
            <button type="button" className="row-card" onClick={() => navigate(`/koproq/${item.id}`)}>
              <span className="row-body"><span className="row-title">{item.title}</span></span>
              <svg className="row-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AnalyticsPage() {
  const [query, setQuery] = useState("");
  const [data, setData] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const search = async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api<unknown>("analytics", { query }));
    } catch (searchError: unknown) {
      setError(messageOf(searchError));
    } finally {
      setLoading(false);
    }
  };
  return (
    <section className="section">
      <h2 className="section-title">Analitika</h2>
      <SearchBar value={query} onChange={setQuery} placeholder="Model yoki parametrlarni izlang…" />
      <Button onClick={() => void search()}>Qidirish</Button>
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={() => void search()} /> : data ? (
        <pre className="more-json">{JSON.stringify(data, null, 2)}</pre>
      ) : <EmptyState title="Model yoki parametrlarni kiriting." description="Narx tarixi va qidiruv natijasi shu yerda ko‘rinadi." />}
    </section>
  );
}

function StaffPage() {
  const [tab, setTab] = useState<"staff" | "analytics" | "shop">("staff");
  const [data, setData] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const path = tab === "staff" ? "operations_staff" : tab === "analytics" ? "analytics_staff" : "operations_staff";
    void api<unknown>(path, tab === "shop" ? { op: "list", kind: "shop" } : { op: "list" })
      .then((value) => { if (!cancelled) setData(value); })
      .catch((loadError: unknown) => { if (!cancelled) setError(messageOf(loadError)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [tab]);

  const open = () => {
    setRequestId(newRequestId());
    setActionError(null);
    setAction(true);
  };
  const submit = async (values: Record<string, string>) => {
    setBusy(true);
    setActionError(null);
    try {
      const path = tab === "staff" ? "operations_staff" : tab === "analytics" ? "analytics_staff" : "operations_staff";
      if (tab === "shop") {
        await api("action", {
          cmd: "shop_manager",
          args: [Number(values.uid), values.name, values.enabled === "true" ? 1 : 0],
          requestId,
        });
      } else {
        await api(path, {
          op: "save",
          uid: Number(values.uid),
          rights: values.rights,
          companies: values.companies,
        });
      }
      setAction(false);
    } catch (saveError: unknown) {
      setActionError(messageOf(saveError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="section">
      <h2 className="section-title">Xodimlar va ruxsatlar</h2>
      <div className="segmented">
        {([
          ["staff", "Xodimlar"],
          ["analytics", "Analitika"],
          ["shop", "Do‘kon menejeri"],
        ] as const).map(([id, label]) => (
          <button key={id} type="button" className={tab === id ? "segment is-active" : "segment"} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={() => setTab(tab)} /> : (
        <pre className="more-json">{data ? JSON.stringify(data, null, 2) : "Hozircha ma’lumot yo‘q."}</pre>
      )}
      <Button onClick={open}>Xodimni saqlash</Button>
      <ActionSheet
        open={action}
        title="Xodim va ruxsatlar"
        fields={[
          { name: "uid", label: "Telegram ID", type: "number" },
          { name: "name", label: "Ism" },
          { name: "rights", label: "Ruxsatlar (vergul bilan)" },
          { name: "companies", label: "Kompaniyalar (vergul bilan)" },
          { name: "enabled", label: "Faol (true/false)", value: "true" },
        ]}
        busy={busy}
        error={actionError}
        onClose={() => setAction(false)}
        onSubmit={(values) => void submit(values)}
      />
    </section>
  );
}

function ExcelPage() {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void api<unknown>("view", { view: "excel" })
      .then((value) => { if (!cancelled) setData(typeof value === "object" && value ? value as Record<string, unknown> : null); })
      .catch((loadError: unknown) => { if (!cancelled) setError(messageOf(loadError)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const open = () => {
    setRequestId(newRequestId());
    setActionError(null);
    setAction(true);
  };
  const submit = async (values: Record<string, string>) => {
    setBusy(true);
    setActionError(null);
    try {
      await api("action", { cmd: "set_excel_url", args: [values.url], requestId });
      setAction(false);
      window.location.reload();
    } catch (saveError: unknown) {
      setActionError(messageOf(saveError));
    } finally {
      setBusy(false);
    }
  };
  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={() => window.location.reload()} />;
  const url = typeof data?.url === "string" ? data.url : "";
  return (
    <section className="section">
      <h2 className="section-title">Excel</h2>
      {url ? <a className="card more-link" href={url} target="_blank" rel="noreferrer">Excel havolasini ochish</a> : <EmptyState />}
      <Button variant="tinted" onClick={open}>Havolani sozlash</Button>
      <ActionSheet open={action} title="Excel havolasi" fields={[{ name: "url", label: "Havola", value: url }]} busy={busy} error={actionError} onClose={() => setAction(false)} onSubmit={(values) => void submit(values)} />
    </section>
  );
}

function ProfilePage() {
  const session = useSession();
  const [reload, setReload] = useState(false);
  const role = ROLE_LABEL[session.role as Role] ?? "Ruxsat yo‘q";
  return (
    <section className="section">
      <h2 className="section-title">Profil</h2>
      <div className="card more-profile">
        <strong>{session.name ?? role}</strong>
        <span className="row-sub">{role}</span>
      </div>
      <Button variant="tinted" onClick={() => setReload(true)}>Ma’lumotlarni yangilash</Button>
      {reload ? <ProfileReload /> : null}
    </section>
  );
}

function ProfileReload() {
  useEffect(() => window.location.reload(), []);
  return <LoadingState />;
}
