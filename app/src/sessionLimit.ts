import type { SupabaseClient } from "@supabase/supabase-js";
import { clearStoredCompanyCaches } from "./companyCache";
import { browserSessionExpiresAt } from "./userAccess";

/** Encerra no navegador a sessão que passou de 4 horas desde o login e agenda o encerramento das demais. */
export function enforceBrowserSessionLimit(client: SupabaseClient, now = () => Date.now()): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expiresAt = 0;
  const expire = () => {
    expiresAt = 0;
    // O cache da empresa fica no IndexedDB; apaga junto com a sessão vencida, em qualquer página aberta.
    void clearStoredCompanyCaches().catch(() => undefined);
    void client.auth.signOut({ scope: "local" });
  };
  const schedule = () => {
    clearTimeout(timer);
    if (!expiresAt) return;
    const remaining = expiresAt - now();
    if (remaining <= 0) expire();
    else timer = setTimeout(schedule, Math.min(remaining, 60 * 60 * 1000));
  };
  const { data } = client.auth.onAuthStateChange((_event, session) => {
    expiresAt = session ? browserSessionExpiresAt(session.user) : 0;
    setTimeout(schedule, 0);
  });
  // Timers pausam com o computador suspenso; confere novamente ao voltar para a aba.
  const recheck = () => { if (document.visibilityState === "visible") schedule(); };
  const hasDocument = typeof document !== "undefined";
  if (hasDocument) document.addEventListener("visibilitychange", recheck);
  return () => {
    clearTimeout(timer);
    if (hasDocument) document.removeEventListener("visibilitychange", recheck);
    data.subscription.unsubscribe();
  };
}
