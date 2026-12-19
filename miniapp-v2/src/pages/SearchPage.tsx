import { PageHead } from "../components/PageHead";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { api } from "../api";
import { SearchBar } from "../components/SearchBar";
import { EmptyState, LoadingState } from "../components/States";
import { GoodsCard } from "../components/GoodsCard";
import { matchesQuery, companyName } from "../goods/api-types";
import { useSession } from "../session";

type Result = { title: string; subtitle: string; to: string };

export function SearchPage() {
  const session = useSession();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [loading, setLoading] = useState(true);
  const [groups, setGroups] = useState<Record<string, Result[]>>({});

  useEffect(() => {
    setParams(query ? { q: query } : {}, { replace: true });
  }, [query, setParams]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void (async () => {
      const next: Record<string, Result[]> = {};
      const load = async (view: string) => {
        try {
          return await api<unknown>("view", { view });
        } catch {
          return null;
        }
      };

      if (session.rights.includes("orders") || session.rights.includes("prices") || session.role === "admin" || session.role === "business") {
        const [orders, stock, pickup] = await Promise.all([load("orders"), load("stock"), load("pickup")]);
        next["Buyurtmalar"] = arrayOf(orders).flatMap((item) => {
          const record = item as Record<string, unknown>;
          const id = record.id;
          const title = typeof record.model === "string" ? record.model : "Buyurtma";
          const number = typeof record.number === "string" ? `#${record.number}` : "";
          return id == null ? [] : [{ title, subtitle: `${companyName(record)} ${number}`.trim(), to: `/tovarlar/lot/${id}` }];
        });
        next["Ombor"] = arrayOf(stock).flatMap((item) => {
          const record = item as Record<string, unknown>;
          const title = typeof record.model === "string" ? record.model : "Mahsulot";
          return [{ title, subtitle: companyName(record), to: "/tovarlar/stock" }];
        });
        next["Olinmagan"] = arrayOf(pickup).flatMap((item) => {
          const record = item as Record<string, unknown>;
          const title = typeof record.model === "string" ? record.model : "Yuk";
          return [{ title, subtitle: companyName(record), to: "/tovarlar/pending" }];
        });
      }

      if (session.rights.includes("sales_read") || session.role === "admin" || session.role === "business") {
        const customers = await load("customers");
        next["Mijozlar"] = arrayOf(customers).flatMap((item) => {
          const record = item as Record<string, unknown>;
          const name = typeof record.name === "string" ? record.name : "";
          return name ? [{ title: name, subtitle: "Mijoz", to: "/savdo/customers" }] : [];
        });
      }

      if (session.rights.includes("banks") || session.rights.includes("bank_pay") || session.rights.includes("bank_edit") || session.role === "admin" || session.role === "business") {
        const banks = await load("banks");
        next["Kartalar"] = arrayOf(banks).flatMap((bank) => {
          const record = bank as Record<string, unknown>;
          const cards = Array.isArray(record.cards) ? record.cards : [];
          return cards.flatMap((card) => {
            const c = card as Record<string, unknown>;
            const suffix = typeof c.suffix === "string" ? c.suffix : "";
            const holder = typeof c.holder === "string" ? c.holder : "";
            return suffix ? [{ title: `•••• ${suffix}`, subtitle: holder, to: "/moliya/banks" }] : [];
          });
        });
      }

      if (session.rights.includes("expenses") || session.rights.includes("expense_reimburse") || session.role === "admin" || session.role === "business") {
        const center = await load("expense_center");
        next["Xodimlar"] = collectEmployees(center);
      }

      if (!cancelled) {
        setGroups(next);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session]);

  const filtered = useMemo(() => {
    const next: Record<string, Result[]> = {};
    for (const [title, results] of Object.entries(groups)) {
      const found = results.filter((result) => matchesQuery(`${result.title} ${result.subtitle}`, query));
      if (found.length) next[title] = found;
    }
    return next;
  }, [groups, query]);

  return (
    <section className="section">
      <PageHead title="Qidiruv" back="/" />
      <SearchBar value={query} onChange={setQuery} placeholder="Model, buyurtma raqami, mijoz, karta…" />
      {loading ? (
        <LoadingState />
      ) : Object.keys(filtered).length === 0 ? (
        <EmptyState title="Hech narsa topilmadi" description="Model, buyurtma raqami yoki mijoz nomini tekshiring." />
      ) : (
        Object.entries(filtered).map(([title, results]) => (
          <section className="section" key={title}>
            <h3 className="goods-subtitle">{title}</h3>
            <ul className="list goods-list">
              {results.map((result, index) => (
                <li key={`${result.to}-${result.title}-${index}`}>
                  <GoodsCard
                    title={result.title}
                    subtitle={result.subtitle}
                    onClick={() => navigate(result.to)}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </section>
  );
}

function arrayOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function collectEmployees(center: unknown): Result[] {
  if (!center || typeof center !== "object") return [];
  const record = center as Record<string, unknown>;
  const companies = Array.isArray(record.companies) ? record.companies : [];
  const seen = new Set<string>();
  const results: Result[] = [];
  for (const company of companies) {
    const c = company as Record<string, unknown>;
    const people = Array.isArray(c.people) ? c.people : [];
    for (const person of people) {
      const p = person as Record<string, unknown>;
      const name = typeof p.name === "string" ? p.name : typeof person === "string" ? person : "";
      if (name && !seen.has(name)) {
        seen.add(name);
        results.push({ title: name, subtitle: "Xodim", to: "/moliya/expenses" });
      }
    }
  }
  return results;
}
