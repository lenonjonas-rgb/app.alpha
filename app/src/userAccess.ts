export const roleLabels = { owner: "Master", admin: "Administrativo", technician: "Técnico", manager: "Gestor legado" } as const;
export type CompanyRole = keyof typeof roleLabels;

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

export function quoteApprovalActor(userId: string | null, login: string) {
  return { userId: userId ?? "local", name: login.trim() || userId || "Usuário local" };
}
