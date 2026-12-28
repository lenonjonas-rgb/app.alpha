import { useState } from "react";
import { supabase } from "./supabase";
import { loginEmail, signInWithPin } from "./userAccess";
import { errorMessage } from "./useDatabase";

export function PortalLogin({ intro }: { intro: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <form className="tech-panel" onSubmit={async (event) => {
    event.preventDefault();
    if (!supabase) return;
    const form = new FormData(event.currentTarget);
    setBusy(true); setError("");
    try {
        const result = await signInWithPin((credentials) => supabase!.auth.signInWithPassword(credentials),
          loginEmail(String(form.get("login"))), String(form.get("password")));
      if (result.error) throw result.error;
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }}>
    <p>{intro}</p>
    {!supabase && <p role="alert" className="tech-error">Configuração Supabase ausente. Contate a assistência.</p>}
    {error && <p role="alert" className="tech-error">{error}</p>}
    <label>Usuário<input name="login" type="text" placeholder="academia.aupha" autoComplete="username" required /></label>
    <label>Senha<input name="password" type="password" autoComplete="current-password" required /></label>
    <button disabled={busy || !supabase}>{busy ? "Entrando…" : "Entrar"}</button>
  </form>;
}
