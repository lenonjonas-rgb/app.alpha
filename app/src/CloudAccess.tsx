import { useState } from "react";
import type { FormEvent } from "react";
import { Cloud, LogIn, RefreshCw, ShieldCheck } from "lucide-react";
import "./CloudAccess.css";

export type CloudScreenMode =
  | "configuration"
  | "login"
  | "loading"
  | "unavailable";

export function CloudAccess({
  mode,
  email,
  error,
  busy,
  onLogin,
  onRetry,
  onSignOut,
}: {
  mode: CloudScreenMode;
  email: string;
  error: string;
  busy: boolean;
  onLogin: (email: string, password: string) => void;
  onRetry: () => void;
  onSignOut: () => void;
}) {
  const [loginEmail, setLoginEmail] = useState(email);
  const [password, setPassword] = useState("");
  const isLogin = mode === "login";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isLogin) onLogin(loginEmail.trim(), password);
  }

  return (
    <main className="cloud-screen">
      <section className="cloud-card">
        <div className="cloud-mark">
          <Cloud size={23} />
        </div>
        <p className="cloud-eyebrow">ALPHA TEC / AMBIENTE SEGURO</p>
        <h1>
          {mode === "configuration"
            ? "Configuração necessária"
            : isLogin
              ? "Entrar na sua conta"
              : mode === "loading"
                ? "Conectando"
                : "Não foi possível carregar"}
        </h1>
        <p className="cloud-description">
          {mode === "configuration"
            ? "Este deploy está protegido contra uso sem banco configurado."
            : isLogin
              ? "Entre com seu usuário autorizado do Alpha Tec."
              : mode === "loading"
                ? "Validando sua sessão e carregando os dados da empresa."
                : "Verifique a conexão ou a mensagem acima antes de continuar. Os dados não foram substituídos por uma demonstração."}
        </p>

        {mode === "configuration" && (
          <div className="cloud-help">
            <ShieldCheck size={19} />
            <p>
              Configure <code>VITE_SUPABASE_URL</code> e{" "}
              <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> (ou a chave anon
              legada) nas variáveis de ambiente do deploy. Nunca coloque a
              chave <code>service_role</code> no frontend.
            </p>
          </div>
        )}

        {error && (
          <div className="cloud-error" role="alert">
            {error}
          </div>
        )}

        {isLogin && (
          <form className="cloud-form" onSubmit={submit}>
            <label>
              Usuário ou e-mail
              <input
                type="text"
                placeholder="joao.aupha"
                autoComplete="username"
                value={loginEmail}
                onChange={(event) => setLoginEmail(event.target.value)}
                required
              />
            </label>
            <label>
              Senha
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </label>
            <button className="button primary" type="submit" disabled={busy}>
              <LogIn size={17} />
              {busy ? "Entrando…" : "Entrar"}
            </button>
            <small>
              Use o login fornecido pelo Master (ex.: joao.aupha).
              Contas já existentes podem continuar usando o e-mail.
            </small>
          </form>
        )}

        {mode === "unavailable" && (
          <div className="cloud-buttons">
            <button className="button primary" onClick={onRetry} disabled={busy}>
              <RefreshCw size={17} />
              Tentar novamente
            </button>
            <button
              className="button secondary"
              onClick={onSignOut}
              disabled={busy}
            >
              Sair da conta
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
