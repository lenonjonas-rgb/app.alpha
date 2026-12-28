import { useState } from "react";
import type { FormEvent } from "react";
import {
  BarChart3, CalendarCheck, Cloud, LogIn, QrCode, Receipt, RefreshCw, ShieldCheck, Smartphone, Wallet,
} from "lucide-react";
import "./CloudAccess.css";

const features = [
  { icon: CalendarCheck, title: "Agenda e ordens de serviço", text: "Do chamado à OS finalizada, com checklist, fotos e assinatura." },
  { icon: Smartphone, title: "App do técnico", text: "Check-in com GPS, relatório e fotos direto do celular." },
  { icon: QrCode, title: "QR code nos equipamentos", text: "Histórico de manutenção e abertura de chamado na câmera do cliente." },
  { icon: Wallet, title: "Financeiro completo", text: "Contas a pagar e receber, caixa, cobranças e conciliação." },
  { icon: Receipt, title: "Vendas e notas fiscais", text: "Orçamentos, propostas, pedidos e emissão de NF-e e NFS-e." },
  { icon: BarChart3, title: "Relatórios gerenciais", text: "Indicadores de atendimento, TMA e faturamento em tempo real." },
];

function LandingHero() {
  return <section className="cloud-hero">
    <div className="cloud-hero-brand">ALPHA <span>TEC</span><i>.</i></div>
    <p className="cloud-hero-eyebrow">Gestão para assistência técnica</p>
    <h2>Sua assistência técnica no controle total, <span>do chamado à nota fiscal.</span></h2>
    <p className="cloud-hero-lead">
      Agenda, ordens de serviço, app do técnico, QR code nos equipamentos, financeiro e notas fiscais
      em um só lugar. Na nuvem, seguro e acessível de qualquer lugar.
    </p>
    <ul className="cloud-features">
      {features.map(({ icon: Icon, title, text }) => <li key={title}>
        <span><Icon size={19} /></span>
        <div><strong>{title}</strong><small>{text}</small></div>
      </li>)}
    </ul>
    <div className="cloud-preview" aria-hidden="true">
      <div className="cloud-preview-metric"><small>Atendimentos hoje</small><strong>12</strong><em>+3 em rota</em></div>
      <div className="cloud-preview-metric"><small>Chamados abertos</small><strong>4</strong><em>TMA 2h 15min</em></div>
      <div className="cloud-preview-chart">
        {[42, 64, 51, 78, 69, 92, 85].map((height, index) => <span key={index} style={{ height: `${height}%` }} />)}
      </div>
    </div>
    <div className="cloud-trust">
      <span><ShieldCheck size={15} />Dados protegidos na nuvem</span>
      <span><Cloud size={15} />Sempre atualizado</span>
      <span><Smartphone size={15} />Android para a equipe de campo</span>
    </div>
  </section>;
}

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
    <main className={`cloud-screen${isLogin ? " cloud-landing" : ""}`}>
      {isLogin && <LandingHero />}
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
