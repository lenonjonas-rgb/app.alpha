import { useState } from "react";
import { supabase } from "./supabase";
import { authPassword, passwordPinPattern, validPasswordPin } from "./userAccess";
import { errorMessage } from "./useDatabase";

export function PasswordSettings() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  return <details className="settings-section">
    <summary>Alterar minha senha</summary>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    <form onSubmit={async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const fields = new FormData(form);
      setError(""); setMessage(""); setBusy(true);
      try {
        if (!supabase) throw new Error("Supabase não configurado.");
        const password = String(fields.get("password"));
        if (!validPasswordPin(password)) throw new Error("Use uma senha numérica de 4 a 20 dígitos.");
        if (password !== fields.get("confirm")) throw new Error("As senhas não coincidem.");
        const result = await supabase.auth.updateUser({ password: authPassword(password) });
        if (result.error) throw result.error;
        form.reset();
        setMessage("Senha alterada.");
      } catch (cause) { setError(errorMessage(cause)); }
      finally { setBusy(false); }
    }}>
      <label className="field">Nova senha (somente números, mínimo 4)<input name="password" type="password" inputMode="numeric" pattern={passwordPinPattern} minLength={4} maxLength={20} autoComplete="new-password" required /></label>
      <label className="field">Confirmar nova senha<input name="confirm" type="password" inputMode="numeric" pattern={passwordPinPattern} minLength={4} maxLength={20} autoComplete="new-password" required /></label>
      <button className="button primary" disabled={busy}>{busy ? "Salvando…" : "Alterar senha"}</button>
    </form>
  </details>;
}
