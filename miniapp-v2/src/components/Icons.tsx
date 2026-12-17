const PATHS: Record<string, string> = {
  "search": "M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5",
  "stock": "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8",
  "pending": "M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2",
  "orders": "M6 3h9l3 3v15H6zM9 9h6M9 13h6M9 17h4",
  "order": "M6 3h9l3 3v15H6zM9 9h6M9 13h6M9 17h4",
  "purchases": "M6 3h9l3 3v15H6zM9 9h6M9 13h6M9 17h4",
  "history": "M4 12a8 8 0 108-8 8 8 0 00-7 4M4 4v4h4M12 8v4l3 2",
  "expense": "M3 7h18v10H3zM12 10a2 2 0 100 4 2 2 0 000-4z",
  "expenses": "M3 7h18v10H3zM12 10a2 2 0 100 4 2 2 0 000-4z",
  "company-pay": "M3 7h18v10H3zM12 10a2 2 0 100 4 2 2 0 000-4z",
  "customer-pay": "M3 7h18v10H3zM12 10a2 2 0 100 4 2 2 0 000-4z",
  "customer-debt": "M3 7h18v10H3zM12 10a2 2 0 100 4 2 2 0 000-4z",
  "card-pay": "M3 6h18v12H3zM3 10h18M7 15h4",
  "card-limit": "M3 6h18v12H3zM3 10h18M7 15h4",
  "banks": "M3 6h18v12H3zM3 10h18M7 15h4",
  "pick": "M4 12l5 5L20 6",
  "sale": "M4 4h7l9 9-7 7-9-9zM8 8h.01",
  "new-purchase": "M3 4h2l2 11h11l2-8H6M9 20h.01M17 20h.01",
  "customers": "M12 4a4 4 0 100 8 4 4 0 000-8zM4 21c1-4 4-6 8-6s7 2 8 6",
  "profile": "M12 4a4 4 0 100 8 4 4 0 000-8zM4 21c1-4 4-6 8-6s7 2 8 6",
  "staff": "M12 4a4 4 0 100 8 4 4 0 000-8zM4 21c1-4 4-6 8-6s7 2 8 6",
  "returns": "M9 7L4 12l5 5M4 12h11a5 5 0 015 5",
  "export": "M12 16V4M7 9l5-5 5 5M4 20h16",
  "shop": "M4 10v10h16V10M3 10l2-6h14l2 6zM10 20v-6h4v6",
  "companies": "M4 21V4h10v17M14 9h6v12M3 21h18M8 8h2M8 12h2M8 16h2",
  "new-company": "M12 5v14M5 12h14",
  "company-filter": "M3 5h18l-7 8v6l-4-2v-4z",
  "profit": "M4 17l5-6 4 3 7-8M15 6h5v5",
  "analytics": "M4 20V10M10 20V4M16 20v-7M3 20h18",
  "excel": "M4 4h16v16H4zM4 10h16M4 15h16M10 4v16",
};

export function FeatureIcon({ id }: { id: string }) {
  return (
    <svg className="feature-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[id] ?? "M5 5h14v14H5z"} />
    </svg>
  );
}
