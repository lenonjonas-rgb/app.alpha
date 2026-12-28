import { useCallback, useEffect, useRef, useState } from "react";
import type { MaintenanceContract } from "./domain";
import type { ServiceRequest } from "./serviceRequests";
import { formatServiceRequestNumber } from "./serviceRequests";
import { supabase } from "./supabase";
import { errorMessage } from "./useDatabase";

export type NotificationKind = "maintenance" | "request";
export type AppNotification = {
  key: string;
  kind: NotificationKind;
  title: string;
  detail: string;
  /** Data usada para ordenar (ISO). */
  at: string;
  urgent: boolean;
};
export type NotificationState = { readAt?: string; dismissedAt?: string };
export type NotificationStates = Record<string, NotificationState>;
type MaintenanceAlert = { contract: MaintenanceContract; date: string; daysUntil: number };

export const maintenanceNotificationKey = (contractId: string, date: string) => `maintenance:${contractId}:${date}`;
export const requestNotificationKey = (requestId: string) => `request:${requestId}`;

/** Chamados pendentes (Aberto/Em análise) e visitas de manutenção a agendar viram notificações do sininho. */
export function buildNotifications(maintenance: MaintenanceAlert[], requests: ServiceRequest[],
  names: { client: (id: string) => string; equipment: (request: ServiceRequest) => string },
  displayDate: (date: string) => string): AppNotification[] {
  const fromRequests = requests.filter((request) => request.status === "Aberto" || request.status === "Em análise")
    .map((request): AppNotification => ({
      key: requestNotificationKey(request.id),
      kind: "request",
      title: `Novo chamado ${formatServiceRequestNumber(request)} · ${names.client(request.clientId)}`,
      detail: `${names.equipment(request)}: ${request.description}`,
      at: request.createdAt,
      urgent: request.status === "Aberto",
    }));
  const fromMaintenance = maintenance.map(({ contract, date, daysUntil }): AppNotification => ({
    key: maintenanceNotificationKey(contract.id, date),
    kind: "maintenance",
    title: `Visita de manutenção para agendar · ${contract.name}`,
    detail: `${names.client(contract.clientId)} · visita ${displayDate(date)} · ${daysUntil < 0 ? `${Math.abs(daysUntil)} dia(s) atrasada`
      : daysUntil === 0 ? "hoje" : `em ${daysUntil} dia(s)`}`,
    at: `${date}T00:00:00`,
    urgent: daysUntil <= 0,
  }));
  return [...fromRequests, ...fromMaintenance].sort((a, b) => b.at.localeCompare(a.at));
}

export function visibleNotifications(list: AppNotification[], states: NotificationStates) {
  return list.filter((item) => !states[item.key]?.dismissedAt);
}
export function unreadNotifications(list: AppNotification[], states: NotificationStates) {
  return visibleNotifications(list, states).filter((item) => !states[item.key]?.readAt);
}

type Scope = { cloud: boolean; companyId: string | null; userId: string | null };
type Row = { key: string; read_at: string | null; dismissed_at: string | null };
const localKey = (scope: Scope) => `alpha-tec.notifications.v1.${scope.companyId ?? "local"}.${scope.userId ?? "local"}`;

function readLocal(scope: Scope): NotificationStates {
  try {
    const value = JSON.parse(localStorage.getItem(localKey(scope)) ?? "{}") as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? value as NotificationStates : {};
  } catch { return {}; }
}

/** Lido/excluído por usuário: no Supabase quando há nuvem (sincroniza entre aparelhos) e no navegador no modo local. */
export function useNotificationStates(scope: Scope) {
  const { cloud, companyId, userId } = scope;
  const remote = cloud && !!supabase && !!companyId && !!userId;
  const [states, setStatesValue] = useState<NotificationStates>({});
  const latest = useRef<NotificationStates>({});
  const setStates = useCallback((value: NotificationStates) => { latest.current = value; setStatesValue(value); }, []);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (!remote) {
      void Promise.resolve().then(() => { if (active) setStates(readLocal({ cloud, companyId, userId })); });
      return () => { active = false; };
    }
    void Promise.resolve(supabase!.from("notification_states").select("key,read_at,dismissed_at").eq("company_id", companyId!))
      .then((result) => {
        if (!active) return;
        if (result.error) { setError(errorMessage(result.error)); return; }
        setStates(Object.fromEntries((result.data as Row[]).map((row) => [row.key,
          { ...(row.read_at ? { readAt: row.read_at } : {}), ...(row.dismissed_at ? { dismissedAt: row.dismissed_at } : {}) }])));
      });
    return () => { active = false; };
  }, [remote, cloud, companyId, userId, setStates]);

  const update = useCallback((keys: string[], change: (current: NotificationState, now: string) => NotificationState) => {
    if (!keys.length) return;
    const now = new Date().toISOString();
    const previous = latest.current;
    const next = { ...previous };
    keys.forEach((key) => { next[key] = change(previous[key] ?? {}, now); });
    setStates(next);
    setError("");
    if (!remote) {
      try { localStorage.setItem(localKey({ cloud, companyId, userId }), JSON.stringify(next)); }
      catch (cause) { setError(errorMessage(cause)); }
      return;
    }
    const rows = keys.map((key) => ({ user_id: userId!, company_id: companyId!, key,
      read_at: next[key]?.readAt ?? null, dismissed_at: next[key]?.dismissedAt ?? null, updated_at: now }));
    void Promise.resolve(supabase!.from("notification_states").upsert(rows, { onConflict: "user_id,company_id,key" }))
      .then((result) => {
        if (!result.error) return;
        const reverted = { ...latest.current };
        keys.forEach((key) => { if (previous[key]) reverted[key] = previous[key]; else delete reverted[key]; });
        setStates(reverted);
        setError(`Não foi possível salvar a notificação: ${errorMessage(result.error)}`);
      });
  }, [remote, cloud, companyId, userId, setStates]);

  return {
    states,
    error,
    dismissError: () => setError(""),
    markRead: (keys: string[]) => update(keys, (current, now) => ({ ...current, readAt: current.readAt ?? now })),
    markUnread: (keys: string[]) => update(keys, (current) => ({ ...current, readAt: undefined })),
    dismiss: (keys: string[]) => update(keys, (current, now) => ({ ...current, readAt: current.readAt ?? now, dismissedAt: now })),
  };
}
