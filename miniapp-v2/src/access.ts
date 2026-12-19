export const ROLES = ["admin", "business", "operations", "manager", "analytics", "denied"] as const;

export type Role = (typeof ROLES)[number];

export type Session = {
  role: Role;
  uid: number;
  rights: string[];
  name?: string;
  /** Companies assigned to an operations staff member (staff_home.companies). */
  companies?: { id: number; name: string }[];
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Administrator",
  business: "Biznes",
  operations: "Xodim",
  manager: "Do‘kon menejeri",
  analytics: "Analitika",
  denied: "Ruxsat yo‘q",
};

type Bootstrap = {
  role: Role;
  uid: number;
  initial_view: string | null;
  initial?: unknown;
};

export function sessionFromBootstrap(data: Bootstrap): Session {
  const rights =
    data.role === "operations" && isRecord(data.initial) && stringList(data.initial.rights)
      ? data.initial.rights
      : [];
  const name =
    data.role === "operations" && isRecord(data.initial) && typeof data.initial.name === "string"
      ? data.initial.name
      : undefined;
  const companies =
    data.role === "operations" && isRecord(data.initial) && Array.isArray((data.initial as { companies?: unknown }).companies)
      ? ((data.initial as { companies: unknown[] }).companies.filter(
          (item): item is { id: number; name: string } => isRecord(item) && typeof (item as { id?: unknown }).id === "number" && typeof (item as { name?: unknown }).name === "string",
        ))
      : undefined;
  return { role: data.role, uid: data.uid, rights, name, companies };
}

export type Audience =
  | { kind: "staff" }
  | { kind: "owner" }
  | { kind: "operations" }
  | { kind: "right"; any: string[] }
  | { kind: "shop" }
  | { kind: "analytics" };

/** Admin sees everything. Other roles only see what the API would allow them to open. */
export function canSee(session: Session, audience: Audience): boolean {
  const { role, rights } = session;
  if (role === "denied") return false;
  if (role === "admin") return true;
  if (audience.kind === "owner") return false;
  if (role === "business") return true;
  if (audience.kind === "staff") return false;
  if (role === "manager") return audience.kind === "shop";
  if (role === "analytics") return audience.kind === "analytics";
  if (audience.kind === "operations") return true;
  if (audience.kind === "right") return audience.any.some((right) => rights.includes(right));
  if (audience.kind === "shop") return rights.includes("shop_read") || rights.includes("shop_manage");
  return rights.includes("analytics");
}

function isRecord(value: unknown): value is Record<string, unknown> & { rights?: unknown; name?: unknown } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}
