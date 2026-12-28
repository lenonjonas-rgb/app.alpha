export const roleLabels = { owner: "Master", admin: "Administrativo", technician: "Técnico", manager: "Gestor legado", client: "Cliente (academia)" } as const;
export type CompanyRole = keyof typeof roleLabels;
export const companyRoles = ["owner", "admin", "manager", "technician", "client"] as const;

/** Sessões abertas no navegador expiram 4 horas após o login; no APK o login permanece. */
export const browserSessionLimitMs = 4 * 60 * 60 * 1000;
export function browserSessionExpiresAt(user: { last_sign_in_at?: string | null }): number {
  const start = Date.parse(user.last_sign_in_at ?? "");
  return Number.isFinite(start) ? start + browserSessionLimitMs : 0;
}
export function browserSessionExpired(user: { last_sign_in_at?: string | null }, native: boolean, now = Date.now()): boolean {
  const expiresAt = browserSessionExpiresAt(user);
  return !native && expiresAt > 0 && expiresAt <= now;
}

export function equipmentPageUrl(origin: string, companyId: string, equipmentId: string): string {
  const url = new URL("/", origin);
  url.searchParams.set("empresa", companyId);
  url.searchParams.set("equipamento", equipmentId);
  return url.href;
}
export function equipmentPageTarget(search: string): { companyId: string; equipmentId: string } | null {
  const params = new URLSearchParams(search);
  const companyId = params.get("empresa") ?? "";
  const equipmentId = params.get("equipamento") ?? "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(companyId)) return null;
  if (!equipmentId || equipmentId.length > 200) return null;
  return { companyId, equipmentId };
}

export function administratorPortalUrl(role: CompanyRole, native: boolean, href: string): string | null {
  if (native || (role !== "owner" && role !== "admin")) return null;
  const url = new URL(href);
  if (url.searchParams.get("tecnico") !== "1") return null;
  url.searchParams.delete("tecnico");
  return url.href;
}

/** In the Android app the Master chooses between the full panel and the technician view; the last choice is kept. */
export const apkViewKey = "alpha.apk.view";
export function switchPortalUrl(href: string, technician: boolean): string {
  const url = new URL(href);
  url.hash = "";
  if (technician) url.searchParams.set("tecnico", "1");
  else url.searchParams.delete("tecnico");
  return url.href;
}
export function masterOpensPanel(role: CompanyRole | null, storedView: string | null): boolean {
  return role === "owner" && storedView !== "tecnico";
}

export function loginEmail(login: string): string {
  const value = login.trim().toLowerCase();
  if (/^[a-z][a-z0-9]{0,59}\.aupha$/.test(value)) return `${value}@users.aupha.invalid`;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return value;
  throw new Error("Informe seu usuário (ex.: joao.aupha) ou o e-mail da conta existente.");
}

export function displayLogin(email: string): string {
  return email.endsWith("@users.aupha.invalid") ? email.slice(0, -"@users.aupha.invalid".length) : email;
}

/** Senhas novas são numéricas, com no mínimo 4 dígitos. */
export const passwordPinPattern = "\\d{4,20}";
export function validPasswordPin(value: string): boolean {
  return new RegExp(`^${passwordPinPattern}$`).test(value);
}
/** Supabase Auth exige senhas mais longas; o PIN é convertido igualmente no app e em supabase/functions/manage-users. */
export function authPassword(pin: string): string {
  return `AuphaPin#${pin}#Alpha-Tec`;
}

/** Tenta o PIN convertido e, se falhar, a senha como digitada (contas criadas antes do PIN). */
export async function signInWithPin<T extends { error: { code?: string } | null }>(
  signIn: (credentials: { email: string; password: string }) => Promise<T>,
  email: string,
  password: string,
): Promise<T> {
  if (/^\d+$/.test(password)) {
    const result = await signIn({ email, password: authPassword(password) });
    if (!result.error || result.error.code !== "invalid_credentials") return result;
  }
  return signIn({ email, password });
}

export function quoteApprovalActor(userId: string | null, login: string) {
  return { userId: userId ?? "local", name: login.trim() || userId || "Usuário local" };
}
