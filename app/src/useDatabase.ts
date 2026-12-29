import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { Capacitor } from "@capacitor/core";
import { z } from "zod";
import {
  databaseSchema,
  demoDatabase,
  STORAGE_KEY,
  validateDatabase,
} from "./domain";
import type { Database, Quote } from "./domain";
import { assertCompanyAccess, loadCompanyModules } from "./platform";
import { allModuleIds, blockedModuleChange } from "./modules";
import {
  cloudConfigurationError,
  cloudEnabled,
  supabase,
} from "./supabase";
import type { CloudScreenMode } from "./CloudAccess";
import {
  readStoredCompanyCache,
  removeStoredCompanyCache,
  writeStoredCompanyCache,
} from "./companyCache";
import { browserSessionExpired, companyRoles, displayLogin, loginEmail, signInWithPin } from "./userAccess";
import type { CompanyRole } from "./userAccess";

type DatabaseState = {
  data: Database | null;
  error: string;
  loading: boolean;
};

type CompanyCache = {
  version: number;
  companyId: string;
  revision: number;
  data: Database;
};

const companyCacheVersion = 2;
const companyCacheKey = (userId: string) =>
  `alpha-tec.company-cache.v1.${userId}`;

// Cache writes and removals run in order so an older revision never overwrites a newer one.
let cacheQueue: Promise<void> = Promise.resolve();
function queueCacheTask(task: () => Promise<void>) {
  cacheQueue = cacheQueue.then(task).catch((error: unknown) => {
    console.warn("Não foi possível atualizar o cache local da empresa.", error);
  });
  return cacheQueue;
}

function removeCompanyCache(userId: string) {
  return queueCacheTask(() => removeStoredCompanyCache(companyCacheKey(userId)));
}

async function readCompanyCache(userId: string): Promise<CompanyCache | null> {
  try {
    await cacheQueue;
    const cache = (await readStoredCompanyCache(companyCacheKey(userId))) as CompanyCache | null;
    if (!cache) return null;
    if (cache.version !== companyCacheVersion) {
      void removeCompanyCache(userId);
      return null;
    }
    if (
      typeof cache.companyId !== "string" ||
      !cache.companyId ||
      !Number.isInteger(cache.revision) ||
      cache.revision < 0
    )
      throw new Error("Cache local da empresa inválido.");
    return { ...cache, data: validateDatabase(cache.data) };
  } catch (error) {
    console.warn("Não foi possível restaurar o cache local da empresa.", error);
    void removeCompanyCache(userId);
    return null;
  }
}

function writeCompanyCache(
  userId: string,
  companyId: string,
  revision: number,
  data: Database,
) {
  void queueCacheTask(() => writeStoredCompanyCache(
    companyCacheKey(userId),
    { version: companyCacheVersion, companyId, revision, data },
  ));
}

type QuoteApproval = NonNullable<Quote["approval"]>;
type ApprovalCorrections = Map<string, { provisional: QuoteApproval; confirmed: QuoteApproval }>;

function reconcileQuoteApprovals(data: Database, corrections: ApprovalCorrections): Database {
  if (!corrections.size) return data;
  let changed = false;
  const quotes = data.quotes.map((quote) => {
    const correction = corrections.get(quote.id);
    const approval = quote.approval;
    if (!correction || !approval) return quote;
    const { provisional, confirmed } = correction;
    if (approval.approverUserId !== provisional.approverUserId ||
      approval.at !== provisional.at || approval.approverName !== provisional.approverName)
      return quote;
    changed = true;
    return { ...quote, approval: { ...approval, at: confirmed.at, approverName: confirmed.approverName } };
  });
  return changed ? { ...data, quotes } : data;
}

/** Falha de rede ou do gateway (sem código do Postgres), em que a gravação pode não ter chegado ao banco. */
export function transientSaveFailure(status: number | undefined, error: { code?: string; message?: string }): boolean {
  if (error.code) return false;
  return status === 0 || [408, 429, 500, 502, 503, 504].includes(status ?? -1) ||
    /failed to fetch|load failed|network|upstream|timeout|timed out/i.test(error.message ?? "");
}

export function errorMessage(error: unknown): string {
  if (error instanceof z.ZodError)
    return error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
  if (error instanceof DOMException && error.name === "QuotaExceededError")
    return "Armazenamento cheio. Exporte um backup antes de continuar.";
  if (error && typeof error === "object" && "code" in error && error.code === "57014")
    return "O banco excedeu o tempo limite da operação. Tente novamente.";
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string")
    return error.message;
  return error instanceof Error
    ? error.message
    : "Não foi possível concluir a operação.";
}

function load(): { data: Database | null; error: string } {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    const data = saved ? validateDatabase(JSON.parse(saved)) : demoDatabase();
    if (!saved) localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    return { data, error: "" };
  } catch (error) {
    return { data: null, error: errorMessage(error) };
  }
}

export function useDatabase() {
  const [state, setState] = useState<DatabaseState>(() =>
    cloudEnabled
      ? { data: null, error: "", loading: true }
      : { ...load(), loading: false },
  );
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<CompanyRole | null>(null);
  const [modules, setModules] = useState<string[]>(allModuleIds);
  const [companyScope, setCompanyScope] = useState("");
  const [cloudMode, setCloudMode] = useState<CloudScreenMode>(
    cloudEnabled ? (supabase ? "loading" : "configuration") : "login",
  );
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudSaveVersion, setCloudSaveVersion] = useState(0);
  const [cloudSyncState, setCloudSyncState] = useState<
    "idle" | "loading" | "saving" | "synced" | "error"
  >("idle");
  const [cloudError, setCloudError] = useState(
    cloudEnabled
      ? cloudConfigurationError ||
          (!supabase
            ? "Configure as credenciais públicas do projeto Supabase."
            : "")
      : "",
  );
  const current = useRef(state.data);
  const companyId = useRef<string | null>(null);
  const revision = useRef<number | null>(null);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const cloudSaveSequence = useRef(0);
  const activeUserId = useRef<string | null>(null);
  const cloudReady = useRef(false);
  const loadSequence = useRef(0);
  const syncBlocked = useRef(false);
  const saveEpoch = useRef(0);
  const approvalCorrections = useRef<ApprovalCorrections>(new Map());

  const loadCompany = useCallback(async (userId: string, { bypassCache = false } = {}) => {
    if (!supabase) throw new Error("O cliente Supabase não está configurado.");
    if (activeUserId.current !== userId) return false;
    const loadId = ++loadSequence.current;
    approvalCorrections.current.clear();
    cloudReady.current = false;
    companyId.current = null;
    revision.current = null;
    setState((previous) => ({
      ...previous,
      loading: previous.data === null,
    }));
    const membership = await supabase
      .from("company_memberships")
      .select("company_id, role")
      .eq("user_id", userId)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (activeUserId.current !== userId || loadId !== loadSequence.current)
      return false;
    if (membership.error) throw membership.error;
    if (!membership.data) {
      const admin = await supabase.rpc("platform_is_admin");
      if (activeUserId.current !== userId || loadId !== loadSequence.current)
        return false;
      if (!admin.error && admin.data === true) {
        location.replace(`${location.pathname}?plataforma=1`);
        return false;
      }
      throw new Error("Conta sem empresa vinculada. Fale com o administrador da plataforma.");
    }
    const memberRole = z.enum(companyRoles).parse(membership.data.role);
    setRole(memberRole);
    if (memberRole === "technician" || memberRole === "client") {
      void removeCompanyCache(userId);
      location.replace(`${location.pathname}?${memberRole === "technician" ? "tecnico" : "cliente"}=1`);
      return false;
    }
    if (memberRole !== "owner" && memberRole !== "admin") {
      void removeCompanyCache(userId);
      throw new Error("Nível sem acesso ao painel. Solicite ao Master o ajuste do seu usuário.");
    }
    let companyModules: string[];
    try {
      await assertCompanyAccess(supabase);
      companyModules = await loadCompanyModules(supabase);
    } catch (error) {
      void removeCompanyCache(userId);
      throw error;
    }
    if (activeUserId.current !== userId || loadId !== loadSequence.current)
      return false;
    setModules(companyModules);
    companyId.current = membership.data.company_id;
    setCompanyScope(membership.data.company_id);
    const cache = bypassCache ? null : await readCompanyCache(userId);
    if (activeUserId.current !== userId || loadId !== loadSequence.current)
      return false;
    if (cache && cache.companyId === membership.data.company_id) {
      current.current = cache.data;
      setCloudSyncState("loading");
      setState({ data: cache.data, error: "", loading: false });
    } else if (cache) {
      void removeCompanyCache(userId);
    }
    let cachedData: { payload: Database; revision: number } | null = null;
    if (cache && cache.companyId === membership.data.company_id) {
      const latest = await supabase
        .from("company_data")
        .select("revision")
        .eq("company_id", membership.data.company_id)
        .single();
      if (activeUserId.current !== userId || loadId !== loadSequence.current)
        return false;
      if (latest.error) throw latest.error;
      if (Number(latest.data.revision) === cache.revision)
        cachedData = { payload: cache.data, revision: cache.revision };
    }
    const result = cachedData
      ? { data: cachedData, error: null }
      : await supabase
          .from("company_data")
          .select("payload, revision")
          .eq("company_id", membership.data.company_id)
          .single();
    if (activeUserId.current !== userId || loadId !== loadSequence.current)
      return false;
    if (result.error) throw result.error;
    const data = validateDatabase(result.data.payload);
    companyId.current = membership.data.company_id;
    revision.current = Number(result.data.revision);
    current.current = data;
    cloudReady.current = true;
    setCloudError("");
    setCloudMode("loading");
    setCloudSyncState("synced");
    setState({ data, error: "", loading: false });
    writeCompanyCache(userId, membership.data.company_id, revision.current, data);
    return true;
  }, []);

  useEffect(() => {
    if (!cloudEnabled) {
      function sync(event: StorageEvent) {
        if (event.key !== STORAGE_KEY) return;
        try {
          const data = event.newValue
            ? validateDatabase(JSON.parse(event.newValue))
            : null;
          current.current = data;
          setState({
            data,
            error: data ? "" : "Os dados foram removidos em outra aba.",
            loading: false,
          });
        } catch (error) {
          current.current = null;
          setState({
            data: null,
            error: errorMessage(error),
            loading: false,
          });
        }
      }
      window.addEventListener("storage", sync);
      return () => window.removeEventListener("storage", sync);
    }

    if (!supabase) return;

    let active = true;
    const handleSession = async (nextUser: User | null) => {
      if (!active) return;
      if (nextUser && activeUserId.current === nextUser.id) {
        setUser(nextUser);
        return;
      }
      if (!nextUser && activeUserId.current) void removeCompanyCache(activeUserId.current);
      // Sessão do navegador com mais de 4 horas: não reabre o cache; o limite global encerra a sessão.
      if (nextUser && browserSessionExpired(nextUser, Capacitor.isNativePlatform())) {
        void removeCompanyCache(nextUser.id);
        nextUser = null;
      }
      activeUserId.current = nextUser?.id ?? null;
      loadSequence.current += 1;
      saveEpoch.current += 1;
      approvalCorrections.current.clear();
      syncBlocked.current = false;
      setUser(nextUser);
      setRole(null);
      setCompanyScope("");
      setCloudError("");
      setCloudSyncState("idle");
      current.current = null;
      companyId.current = null;
      revision.current = null;
      cloudReady.current = false;
      if (!nextUser) {
        setCloudMode("login");
        setState({ data: null, error: "", loading: false });
        return;
      }
      setState({ data: null, error: "", loading: true });
      setCloudMode("loading");
      setCloudSyncState("loading");
      try {
        await loadCompany(nextUser.id);
      } catch (error) {
        if (!active || activeUserId.current !== nextUser.id) return;
        setCloudError(errorMessage(error));
        setCloudMode("unavailable");
        setState({ data: null, error: "", loading: false });
      }
    };

    let authEventSequence = 0;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      if (_event === "INITIAL_SESSION" || _event === "SIGNED_IN") {
        const eventId = ++authEventSequence;
        // Supabase can emit SIGNED_IN again when the tab regains focus.
        window.setTimeout(() => {
          if (eventId === authEventSequence)
            void handleSession(session?.user ?? null);
        }, 0);
      } else if (_event === "SIGNED_OUT") {
        authEventSequence += 1;
        void handleSession(null);
      }
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [loadCompany]);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) return;
    setCloudBusy(true);
    setCloudError("");
    try {
      const client = supabase;
      const result = await signInWithPin((credentials) => client.auth.signInWithPassword(credentials), loginEmail(email), password);
      if (result.error) throw result.error;
    } catch (error) {
      setCloudError(errorMessage(error));
    } finally {
      setCloudBusy(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    setCloudBusy(true);
    setCloudError("");
    try {
      const result = await supabase.auth.signOut();
      if (result.error) throw result.error;
      if (user) void removeCompanyCache(user.id);
    } catch (error) {
      setCloudError(errorMessage(error));
      setCloudMode("unavailable");
      setState({ data: null, error: "", loading: false });
    } finally {
      setCloudBusy(false);
    }
  }, [user]);

  const retry = useCallback(async () => {
    if (!user) return;
    saveEpoch.current += 1;
    syncBlocked.current = true;
    setCloudMode("loading");
    setCloudError("");
    try {
      if (await loadCompany(user.id)) syncBlocked.current = false;
    } catch (error) {
      setCloudError(errorMessage(error));
      setCloudMode("unavailable");
      setState({ data: null, error: "", loading: false });
    }
  }, [loadCompany, user]);

  function commit(update: Database | ((data: Database) => Database)) {
    const previous = current.current;
    if (!previous)
      throw new Error("Não há uma empresa carregada para salvar alterações.");
    const next =
      typeof update === "function" ? update(previous) : update;
    const validated = validateDatabase(next);

    if (!cloudEnabled) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(validated));
      current.current = validated;
      setState({ data: validated, error: "", loading: false });
      return;
    }
    if (!supabase || !companyId.current || revision.current === null || !cloudReady.current)
      throw new Error("Aguarde a sincronização do banco seguro antes de salvar.");
    if (syncBlocked.current)
      throw new Error("Sincronização pausada. Recarregue os dados antes de editar.");
    const blockedModule = blockedModuleChange(previous, validated, modules);
    if (blockedModule)
      throw new Error(`Esta ação usa o módulo ${blockedModule}, que não está liberado no contrato da empresa.`);

    const approvedIds = new Set(previous.quotes.filter((quote) => quote.status === "Aprovado").map((quote) => quote.id));
    const newApprovals = validated.quotes.flatMap((quote) =>
      quote.status === "Aprovado" && quote.approval && !approvedIds.has(quote.id)
        ? [{ id: quote.id, provisional: quote.approval }]
        : []);
    const queuedUserId = activeUserId.current;
    const queuedCompanyId = companyId.current;
    const queuedSaveSequence = ++cloudSaveSequence.current;
    const queuedEpoch = saveEpoch.current;
    current.current = validated;
    setCloudSyncState("saving");
    setState({ data: validated, error: "", loading: false });
    const save = saveQueue.current
      .then(async () => {
        if (syncBlocked.current || saveEpoch.current !== queuedEpoch)
          throw new Error("Gravação cancelada porque a sincronização foi interrompida.");
        if (
          activeUserId.current !== queuedUserId ||
          companyId.current !== queuedCompanyId
        )
          throw new Error("A sessão mudou antes de salvar as alterações.");
        if (!supabase || revision.current === null)
          throw new Error("Sessão expirada antes de salvar as alterações.");
        const payload = reconcileQuoteApprovals(validated, approvalCorrections.current);
        // Falhas de rede/gateway (ex.: "upstream request timeout") são repetidas antes de descartar a alteração,
        // mas só se a revisão do servidor não mudou: assim uma gravação que chegou ao servidor nunca é reenviada.
        let saved = await supabase.rpc("save_company_data", {
          p_payload: payload,
          p_expected_revision: revision.current,
        });
        for (let attempt = 1; attempt <= 2 && saved.error && transientSaveFailure(saved.status, saved.error); attempt++) {
          const server = await supabase.from("company_data").select("revision").eq("company_id", queuedCompanyId).single();
          if (server.error || Number(server.data.revision) !== revision.current) break;
          await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
          if (saveEpoch.current !== queuedEpoch || activeUserId.current !== queuedUserId) break;
          saved = await supabase.rpc("save_company_data", {
            p_payload: payload,
            p_expected_revision: revision.current,
          });
        }
        if (saveEpoch.current !== queuedEpoch || activeUserId.current !== queuedUserId)
          throw new Error("A sessão mudou antes da confirmação da gravação.");
        if (saved.error) throw saved.error;
        const savedRevision = Number(saved.data);
        if (newApprovals.length) {
          // The approval trigger sets the official timestamp and approver name in the saved revision.
          const result = await supabase.from("company_data")
            .select("revision, quotes:payload->quotes").eq("company_id", queuedCompanyId).single();
          if (saveEpoch.current !== queuedEpoch || activeUserId.current !== queuedUserId)
            throw new Error("A sessão mudou antes da confirmação da aprovação.");
          if (result.error) throw result.error;
          if (Number(result.data.revision) !== savedRevision)
            throw new Error("Os dados mudaram em outra sessão antes da confirmação da aprovação.");
          const quotes = databaseSchema.shape.quotes.parse(result.data.quotes);
          const confirmedApprovals = new Map(quotes.map((quote) => [quote.id, quote.approval]));
          for (const { id, provisional } of newApprovals) {
            const confirmed = confirmedApprovals.get(id);
            if (!confirmed || confirmed.approverUserId !== provisional.approverUserId)
              throw new Error("O servidor não confirmou a aprovação do orçamento.");
            if (confirmed.at !== provisional.at || confirmed.approverName !== provisional.approverName)
              approvalCorrections.current.set(id, { provisional, confirmed });
          }
          if (current.current) {
            const latest = reconcileQuoteApprovals(current.current, approvalCorrections.current);
            current.current = latest;
            setState({ data: latest, error: "", loading: false });
          }
        }
        revision.current = savedRevision;
        if (queuedUserId && queuedCompanyId)
          writeCompanyCache(queuedUserId, queuedCompanyId, savedRevision, reconcileQuoteApprovals(payload, approvalCorrections.current));
        setCloudSaveVersion(queuedSaveSequence);
        if (queuedSaveSequence === cloudSaveSequence.current) setCloudSyncState("synced");
      });
    const confirmed = save.catch(async (error: unknown) => {
      if (saveEpoch.current !== queuedEpoch || activeUserId.current !== queuedUserId)
        throw error;
      const recoveryEpoch = ++saveEpoch.current;
      syncBlocked.current = true;
      cloudReady.current = false;
      setCloudSyncState("error");
      const saveError = `Não foi possível confirmar a gravação. ${errorMessage(error)}`;
      setCloudError(`${saveError}\nRecuperando a última versão salva.`);
      if (user) {
        try {
          const loaded = await loadCompany(user.id, { bypassCache: true });
          if (loaded && saveEpoch.current === recoveryEpoch) {
            syncBlocked.current = false;
            setCloudError(`${saveError}\nA última versão salva foi recuperada. Confira os dados antes de tentar novamente: alterações que não chegaram ao servidor foram descartadas.`);
          }
        } catch (reloadError) {
          if (saveEpoch.current !== recoveryEpoch || activeUserId.current !== queuedUserId)
            throw error;
          setCloudError(
            `${saveError}\nFalha ao recarregar os dados: ${errorMessage(reloadError)}`,
          );
          setCloudMode("unavailable");
          setState({ data: null, error: "", loading: false });
        }
      }
      throw error;
    });
    saveQueue.current = confirmed.catch(() => { /* Save failures already surface via cloudError or the awaiting caller. */ });
    return confirmed;
  }

  return {
    ...state,
    commit,
    cloud: {
      enabled: cloudEnabled,
      mode: cloudMode,
      email: displayLogin(user?.email ?? ""),
      userId: user?.id ?? null,
      role,
      modules: cloudEnabled ? modules : allModuleIds,
      companyId: companyScope || null,
      busy: cloudBusy,
      syncState: cloudSyncState,
      saveVersion: cloudSaveVersion,
      getSaveRequestVersion: () => cloudSaveSequence.current,
      draftScope: cloudEnabled
        ? user && companyScope
          ? `${user.id}.${companyScope}`
          : ""
        : "local",
      error: cloudError,
      signIn,
      signOut,
      retry,
      dismissError: () => setCloudError(""),
    },
  };
}

export function downloadFile(
  name: string,
  content: string,
  type = "application/json",
) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
