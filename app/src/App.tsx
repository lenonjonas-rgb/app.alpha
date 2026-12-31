import { lazy, Suspense, useEffect, useRef, useState } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin from "@fullcalendar/interaction";
import ptBrLocale from "@fullcalendar/core/locales/pt-br";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowRightLeft,
  BarChart3,
  Bell,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  CircleCheck,
  Clock3,
  Copy,
  FileText,
  LayoutList,
  Mail,
  Menu,
  MessageCircle,
  MoreVertical,
  Package,
  Pause,
  Pencil,
  Play,
  Plus,
  Printer,
  Receipt,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  TriangleAlert,
  RefreshCw,
  Undo2,
  Upload,
  Users,
  Wallet,
  Wrench,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import type { Activity, Database, Order, OrderSituation, OrderStatus, Quote } from "./domain";
import {
  allowedActivities,
  appendActivity,
  orderPending,
  changeOrderSituation,
  orderSituation,
  orderSituationGroups,
  changeQuoteStatus,
  countStock,
  convertQuote,
  convertQuoteToSalesOrder,
  currency,
  stockAvailable,
  stockLocationBalance,
  stockReserved,
  demoDatabase,
  displayDate,
  getOrderDetails,
  orderBillingDetails,
  orderValues,
  orderServiceAddress,
  splitAssemblySelections,
  replicateOrder,
  rescheduleOrder,
  shiftDay,
  initials,
  localDay,
  moveStock,
  STORAGE_KEY,
  subtotal,
  total,
  validateDatabase,
} from "./domain";
import { downloadFile, errorMessage, useDatabase } from "./useDatabase";
import { prepareLogo } from "./logoImage";
import { CalendarHover } from "./CalendarHover";
import type { CalendarAnchor } from "./CalendarHover";
import { Badge, Empty, Modal } from "./components";
import { clientReportOptions, matchesClientCategory } from "./clientReporting";
import { DropdownMenu } from "./DropdownMenu";
import type { DropdownAction } from "./DropdownMenu";
import { GroupedNavigation } from "./GroupedNavigation";
import { EditorModal, InventoryCountModal, MovementModal } from "./Forms";
import type { Editor, FormKind } from "./Forms";
import { editorRecordKey, serviceRequestListSchema, serviceRequestOrderDraft } from "./serviceRequests";
import type { ServiceRequest } from "./serviceRequests";
import { NotificationBell } from "./NotificationBell";
import { buildNotifications, maintenanceNotificationKey, useNotificationStates, visibleNotifications } from "./notifications";
import type { AppNotification } from "./notifications";
import { supabase } from "./supabase";
import { CloudAccess } from "./CloudAccess";
import { ActivityEditor, OrderPrintable, OrderWorkspace } from "./OrderWorkspace";
import { orderCancelled, orderDisplaySituation } from "./orderLifecycle";
import { orderCoversDay, orderDurationText, orderLastDay, orderOccurrences } from "./orderSchedule";
import { OrderBillingModal } from "./OrderBillingModal";
import { pendingBillingValues, reverseOrderBilling, serviceOrderInvoices } from "./finance";
import { ReportSettingsPanel } from "./ReportSettingsPanel";
import { UserSettings } from "./UserSettings";
import { PasswordSettings } from "./PasswordSettings";
import { TravelSettings } from "./TravelSettings";
import { QuestionnaireCatalog } from "./QuestionnaireCatalog";
import { catalogRows } from "./equipmentCatalogData";
import { EquipmentBrandCatalog } from "./EquipmentBrandCatalog";
import { AssemblyImportPanel } from "./AssemblyImportPanel";
import { EquipmentSelectionSummary } from "./EquipmentModelPicker";
import { QuoteTable } from "./QuoteTable";
import { quoteInvoiceActions } from "./quoteInvoiceActions";
import { ClientEquipment } from "./ClientEquipment";
import { maintenanceVisitAlerts } from "./maintenanceContracts";
import { apkViewKey, quoteApprovalActor, roleLabels, switchPortalUrl } from "./userAccess";
import type { CompanyRole } from "./userAccess";
import { navigationAllowed } from "./modules";
import { newVersionAvailable } from "./appVersion";
import { AppDownload } from "./AppDownload";
import { formatCnpj, isValidCnpj, lookupCompanyByCnpj, normalizeCnpj } from "./cnpj";
import type { CompanyRegistration } from "./cnpj";
import { financeTabFromHash } from "./financeTabs";
import { preferenceToggle } from "./preferences";
import { documentMailto, documentWhatsapp } from "./documentMessages";
import "./App.css";

const ReportsPanel = lazy(() =>
  import("./Reports").then((module) => ({ default: module.ReportsPanel })),
);
const FinancePanel = lazy(() =>
  import("./FinancePanel").then((module) => ({ default: module.FinancePanel })),
);
const SalesPanel = lazy(() =>
  import("./SalesPanel").then((module) => ({ default: module.SalesPanel })),
);
const PreferencesPanel = lazy(() =>
  import("./PreferencesPanel").then((module) => ({ default: module.PreferencesPanel })),
);
const ServiceRequestsPanel = lazy(() => import("./ServiceRequestsPanel"));

type View =
  | "agenda"
  | "orders"
  | "clients"
  | "equipment"
  | "sales"
  | "stock"
  | "quotes"
  | "reports"
  | "finance"
  | "questionnaires"
  | "settings"
  | "requests"
  | "preferences";
const navigation: {
  id: View;
  label: string;
  icon: LucideIcon;
  group: string;
  hidden?: boolean;
}[] = [
  { id: "agenda", label: "Agenda", icon: CalendarDays, group: "Operação" },
  {
    id: "orders",
    label: "Ordens de serviço",
    icon: FileText,
    group: "Operação",
  },
  { id: "quotes", label: "Orçamentos", icon: LayoutList, group: "Operação" },
  { id: "requests", label: "Chamados", icon: Bell, group: "Operação" },
  { id: "sales", label: "Vendas", icon: ArrowRightLeft, group: "Operação" },
  { id: "clients", label: "Clientes", icon: Users, group: "Cadastros" },
  { id: "equipment", label: "Equipamentos", icon: Wrench, group: "Cadastros" },
  { id: "questionnaires", label: "Questionários", icon: FileText, group: "Cadastros" },
  {
    id: "stock",
    label: "Estoque e serviços",
    icon: Package,
    group: "Cadastros",
  },
  { id: "finance", label: "Financeiro", icon: ArrowRightLeft, group: "Financeiro" },
  { id: "reports", label: "Relatórios", icon: BarChart3, group: "Administração" },
  { id: "settings", label: "Configurações", icon: Settings, group: "Administração" },
  { id: "preferences", label: "Preferências", icon: Settings, group: "Administração", hidden: true },
];
const visibleNavigation = navigation.filter((item) => !item.hidden);
const hashSegment = (section: string) => {
  const [current, value] = location.hash.slice(1).split("/");
  return current === section && value ? decodeURIComponent(value) : undefined;
};
const editorDraftKey = (scope: string) =>
  `alpha-tec.active-editor.v1.${scope}`;
const editorKinds: FormKind[] = [
  "client", "equipment", "product", "service", "order", "quote", "movement",
];
function validEditorServiceRequest(value: unknown) {
  if (!value || typeof value !== "object") return false;
  const request = value as Record<string, unknown>;
  return typeof request.id === "string" && typeof request.title === "string" && typeof request.notes === "string" &&
    typeof request.photoCount === "number";
}
function readEditorDraft(scope: string): Editor | null {
  const key = editorDraftKey(scope);
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (!value || typeof value !== "object" || Array.isArray(value) || !("kind" in value) ||
      typeof value.kind !== "string" || !editorKinds.some((kind) => kind === value.kind))
      return null;
    if (("id" in value && typeof value.id !== "string") ||
      ("date" in value && typeof value.date !== "string") ||
      ("time" in value && typeof value.time !== "string") ||
      ("clientId" in value && typeof value.clientId !== "string") ||
      ("equipmentId" in value && typeof value.equipmentId !== "string") ||
      ("contractId" in value && typeof value.contractId !== "string") ||
      ("serviceRequest" in value && !validEditorServiceRequest(value.serviceRequest)) ||
      ("presentation" in value && (value.presentation !== "proposal" || value.kind !== "quote")))
      return null;
    return { ...value, kind: value.kind as FormKind };
  } catch (error) {
    console.warn("Não foi possível restaurar o formulário em andamento.", error);
    try {
      sessionStorage.removeItem(key);
    } catch (removeError) {
      console.warn("Não foi possível remover o formulário temporário inválido.", removeError);
    }
    return null;
  }
}
const salesTabNames = ["orders", "proposals", "nfe", "contracts", "nfse", "charges"] as const;
const salesTabFromHash = () => {
  const [section, tab] = location.hash.slice(1).split("/");
  return section === "sales" ? salesTabNames.find((item) => item === tab) : undefined;
};
const viewFromHash = () => {
  // Contratos agora ficam em Vendas; mantém links antigos funcionando.
  if (location.hash.slice(1).split("/")[0] === "contracts") history.replaceState(null, "", "#sales/contracts");
  return navigation.find((item) => item.id === location.hash.slice(1).split("/")[0])
    ?.id ?? "agenda";
};
const orderFromHash = () => {
  if (!location.hash.startsWith("#orders/")) return null;
  try {
    return decodeURIComponent(location.hash.slice(8));
  } catch {
    return null;
  }
};

function Brand({
  data,
  compact = false,
}: {
  data: Database;
  compact?: boolean;
}) {
  return data.settings.logo ? (
    <img
      className={`brand-image ${compact ? "compact" : ""}`}
      src={data.settings.logo}
      alt={data.settings.company}
    />
  ) : (
    <div className={`brand-wordmark ${compact ? "compact" : ""}`}>
      <div className="brand-symbol">
        <Wrench size={23} strokeWidth={1.6} />
      </div>
      <div>
        <strong>
          ALPHA<span>TEC</span>
          <i />
        </strong>
        <small>PEÇAS E ACESSÓRIOS</small>
      </div>
    </div>
  );
}

function Recovery({
  error,
  onRestore,
}: {
  error: string;
  onRestore: (data: Database) => void;
}) {
  const [message, setMessage] = useState(error);
  return (
    <main className="recovery">
      <ShieldCheck size={38} />
      <h1>Dados locais indisponíveis</h1>
      <p role="alert">{message}</p>
      <div className="recovery-actions">
        <button
          className="button secondary"
          onClick={() => {
            try {
              downloadFile(
                "alpha-tec-dados-originais.json",
                localStorage.getItem(STORAGE_KEY) ?? "{}",
              );
            } catch (cause) {
              setMessage(errorMessage(cause));
            }
          }}
        >
          <ArrowDownToLine size={17} />
          Exportar dados originais
        </button>
        <label className="button secondary">
          <Upload size={17} />
          Restaurar backup
          <input
            type="file"
            accept=".json,application/json"
            className="file-input"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              try {
                if (file.size > 5_000_000)
                  throw new Error("O arquivo deve ter até 5 MB.");
                onRestore(validateDatabase(JSON.parse(await file.text())));
              } catch (cause) {
                setMessage(errorMessage(cause));
              }
            }}
          />
        </label>
        <button
          className="button primary"
          onClick={() => {
            if (
              confirm(
                "Substituir os dados locais pela demonstração? Exporte os dados originais antes.",
              )
            ) {
              try {
                onRestore(demoDatabase());
              } catch (cause) {
                setMessage(errorMessage(cause));
              }
            }
          }}
        >
          Reiniciar demonstração
        </button>
      </div>
    </main>
  );
}

export default function App() {
  const {
    data,
    error: loadError,
    loading,
    commit,
    cloud,
  } = useDatabase();
  const [view, setView] = useState<View>(viewFromHash);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(
    orderFromHash,
  );
  const [navOpen, setNavOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("Todos");
  const [clientFilter, setClientFilter] = useState("");
  const [clientCategory, setClientCategory] = useState("");
  const [agendaMode, setAgendaMode] = useState("calendar");
  const [stockTab, setStockTab] = useState("products");
  const [inventoryProductId, setInventoryProductId] = useState<string | null>(null);
  const [calendarView, setCalendarView] = useState("dayGridMonth");
  const [calendarTitle, setCalendarTitle] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const restoredEditorScope = useRef("");
  const pendingEditorCleanup = useRef<{
    scope: string;
    editor: Editor;
    targetVersion: number;
  } | null>(null);
  const [clientEquipmentId, setClientEquipmentId] = useState("");
  const [detail, setDetail] = useState<{
    kind: "order" | "quote";
    id: string;
    presentation?: "proposal";
  } | null>(null);
  const [notice, setNotice] = useState("");
  const [requestsVersion, setRequestsVersion] = useState(0);
  const [salesStart, setSalesStart] = useState<{ tab: "nfe" | "nfse"; serviceOrderId?: string; quoteId?: string; nonce: number } | null>(null);
  const [printRequest, setPrintRequest] = useState<{ id: string; technician: boolean } | null>(null);
  const [billingOrderId, setBillingOrderId] = useState("");
  const [error, setError] = useState("");
  const calendar = useRef<FullCalendar>(null);
  const [calendarHover, setCalendarHover] = useState<CalendarAnchor | null>(null);
  useEffect(() => {
    if (!printRequest) return;
    const timer = window.setTimeout(() => {
      window.print();
      setPrintRequest(null);
    }, 50);
    return () => window.clearTimeout(timer);
  }, [printRequest]);
  useEffect(() => {
    function route() {
      setView(viewFromHash());
      if (viewFromHash() !== "sales") setSalesStart(null);
      setExpandedOrderId(orderFromHash());
      setQuery("");
      setStatusFilter("Todos");
      setClientFilter("");
      setNavOpen(false);
    }
    window.addEventListener("hashchange", route);
    return () => window.removeEventListener("hashchange", route);
  }, []);
  useEffect(() => {
    document.title = `${data?.settings.company ?? "Alpha Tec"} | ${navigation.find((item) => item.id === view)?.label}`;
  }, [view, data?.settings.company]);
  const darkTheme = preferenceToggle(data?.settings.preferences, "sistema.temaEscuro");
  useEffect(() => {
    document.documentElement.dataset.theme = darkTheme ? "dark" : "";
  }, [darkTheme]);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(""), 4500);
    return () => clearTimeout(timeout);
  }, [notice]);
  useEffect(() => {
    const scope = cloud.draftScope;
    if (cloud.mode === "unavailable") {
      restoredEditorScope.current = "";
      return;
    }
    if (!data || !scope || restoredEditorScope.current === scope) return;
    restoredEditorScope.current = scope;
    if (editor) return;
    const savedEditor = readEditorDraft(scope);
    if (!savedEditor) return;
    requestAnimationFrame(() => setEditor(savedEditor));
  }, [cloud.draftScope, cloud.mode, data, editor]);
  useEffect(() => {
    if (!editor || !cloud.draftScope) return;
    try {
      sessionStorage.setItem(editorDraftKey(cloud.draftScope), JSON.stringify(editor));
    } catch (error) {
      console.warn("Não foi possível salvar o formulário em andamento.", error);
    }
  }, [cloud.draftScope, editor]);
  useEffect(() => {
    const pending = pendingEditorCleanup.current;
    if (!pending) return;
    if (cloud.saveVersion < pending.targetVersion) return;
    for (const key of [
      editorDraftKey(pending.scope),
      `alpha-tec.form-draft.v1.${pending.scope}.${pending.editor.kind}.${editorRecordKey(pending.editor)}`,
    ]) {
      try {
        sessionStorage.removeItem(key);
      } catch (error) {
        console.warn("Não foi possível remover o rascunho sincronizado.", error);
      }
    }
    pendingEditorCleanup.current = null;
  }, [cloud.saveVersion]);
  const notificationState = useNotificationStates({ cloud: cloud.enabled, companyId: cloud.enabled ? cloud.companyId : null, userId: cloud.userId });
  const canSeeRequests = cloud.enabled && !!cloud.userId && (cloud.role === "owner" || cloud.role === "admin")
    && cloud.modules.includes("operation");
  const allowedNavigation = visibleNavigation.filter((item) => navigationAllowed(item, cloud.modules));
  const homeView = allowedNavigation[0]?.id ?? "settings";
  const viewAllowed = navigationAllowed(navigation.find((item) => item.id === view)!, cloud.modules);
  useEffect(() => {
    if (!viewAllowed) location.hash = homeView;
  }, [viewAllowed, homeView]);
  const [platformAdmin, setPlatformAdmin] = useState(false);
  useEffect(() => {
    const client = supabase;
    if (!client || !cloud.userId || cloud.role !== "owner") return;
    let active = true;
    void client.rpc("platform_is_admin").then((result) => {
      if (active) setPlatformAdmin(!result.error && result.data === true);
    });
    return () => { active = false; setPlatformAdmin(false); };
  }, [cloud.userId, cloud.role]);
  const [bellRequests, setBellRequests] = useState<ServiceRequest[]>([]);
  useEffect(() => {
    if (!canSeeRequests || !supabase) return;
    let active = true;
    const load = () => void Promise.resolve(supabase!.rpc("list_service_requests")).then((result) => {
      if (!active || result.error) return;
      const parsed = serviceRequestListSchema.safeParse(result.data);
      if (parsed.success) setBellRequests(parsed.data);
    });
    load();
    const timer = window.setInterval(load, 60_000);
    window.addEventListener("focus", load);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("focus", load); };
  }, [canSeeRequests, cloud.companyId, requestsVersion]);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  useEffect(() => {
    if (!cloud.enabled) return;
    let active = true;
    const check = () => void newVersionAvailable().then((available) => { if (active && available) setUpdateAvailable(true); });
    const timer = window.setInterval(check, 5 * 60_000);
    window.addEventListener("focus", check);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("focus", check); };
  }, [cloud.enabled]);
  if (cloud.enabled && cloud.mode !== "loading") {
    return (
      <CloudAccess
        mode={cloud.mode}
        email={cloud.email}
        error={cloud.error}
        busy={cloud.busy}
        onLogin={(email, password) => void cloud.signIn(email, password)}
        onRetry={async () => {
          // A aba pode estar com o código anterior ao último deploy, que recusa dados gravados pela versão nova.
          if (await newVersionAvailable()) location.reload();
          else await cloud.retry();
        }}
        onSignOut={() => void cloud.signOut()}
      />
    );
  }
  if (loading || (cloud.enabled && cloud.mode === "loading" && !data))
    return (
      <main className="cloud-screen">
        <div className="cloud-card" role="status">
          Conectando ao banco seguro da empresa…
        </div>
      </main>
    );
  if (!data)
    return <Recovery error={loadError || cloud.error} onRestore={commit} />;
  const database = data;
  const today = localDay();
  const maintenanceAlerts = maintenanceVisitAlerts(database, today);
  const todayDate = new Date(today + "T12:00:00");
  const title = navigation.find((item) => item.id === view)!.label;
  const clientName = (id: string) =>
    database.clients.find((item) => item.id === id)?.name ??
    "Cliente não encontrado";
  const notifications = visibleNotifications(buildNotifications(maintenanceAlerts, canSeeRequests ? bellRequests : [], {
    client: clientName,
    equipment: (request) => database.equipment.find((item) => item.id === request.equipmentId)?.name ?? request.equipmentName,
  }, displayDate), notificationState.states);
  function openNotification(notification: AppNotification) {
    if (notification.kind === "request") { navigate("requests"); return; }
    const alert = maintenanceAlerts.find(({ contract, date }) => maintenanceNotificationKey(contract.id, date) === notification.key);
    if (alert) setEditor({ kind: "order", date: alert.date, time: "09:00", clientId: alert.contract.clientId,
      equipmentId: alert.contract.equipmentIds[0], contractId: alert.contract.id });
  }
  const matches = (...values: string[]) =>
    values
      .join(" ")
      .toLocaleLowerCase("pt-BR")
      .includes(query.toLocaleLowerCase("pt-BR").trim());
  const orders = database.orders
    .filter(
      (item) =>
        (statusFilter === "Canceladas"
          ? orderCancelled(item)
          : statusFilter === "Arquivadas"
            ? getOrderDetails(item).archived && !orderCancelled(item)
            : !getOrderDetails(item).archived) &&
        matches(
          item.code,
          item.title,
          clientName(item.clientId),
          item.technician,
        ) &&
        (statusFilter === "Todos" ||
          statusFilter === "Arquivadas" || statusFilter === "Canceladas" ||
          (statusFilter.startsWith("status:") ? item.status === statusFilter.slice(7) : orderSituation(item) === statusFilter)) &&
        (!clientFilter || item.clientId === clientFilter),
    )
    .sort((first, second) =>
      `${first.date}T${first.time}`.localeCompare(
        `${second.date}T${second.time}`,
      ),
    );
  const clients = database.clients.filter((item) =>
    matchesClientCategory(item, clientCategory) && matches(item.name, item.phone, item.document, item.address, item.group),
  );
  const products = database.products.filter(
    (item) =>
      matches(item.name, item.code) &&
      (statusFilter !== "Baixo estoque" ||
        stockAvailable(database, item.id, database.inventory!.defaultLocationId) <= item.minimum),
  );
  const quotes = database.quotes.filter(
    (item) =>
      matches(item.code, clientName(item.clientId)) &&
      (statusFilter === "Todos" || item.status === statusFilter),
  );
  const activeOrders = database.orders.filter(
    (item) => item.status !== "Finalizada" && !getOrderDetails(item).archived,
  );
  const todayOrders = activeOrders.filter((item) => orderCoversDay(item, today));
  const lowStock = database.products.filter(
    (item) => item.stock <= item.minimum,
  );
  const metricItems = [
    {
      label: "Atendimentos hoje",
      value: todayOrders.length,
      icon: CalendarDays,
      color: "red",
      destination: "agenda" as View,
    },
    {
      label: "Em atendimento",
      value: activeOrders.filter((item) => item.status === "Em atendimento")
        .length,
      icon: Clock3,
      color: "blue",
      destination: "orders" as View,
    },
    {
      label: "Orçamentos em aberto",
      value: database.quotes.filter((item) =>
        ["Rascunho", "Enviado"].includes(item.status),
      ).length,
      icon: FileText,
      color: "amber",
      destination: "quotes" as View,
    },
    {
      label: "Peças com estoque baixo",
      value: lowStock.length,
      icon: Package,
      color: "green",
      destination: "stock" as View,
    },
  ];
  function navigate(next: View) {
    location.hash = next;
    setView(next);
    setExpandedOrderId(null);
    setQuery("");
    setStatusFilter("Todos");
    setClientFilter("");
    setNavOpen(false);
  }
  function act(
    update: (current: Database) => Database,
    success: string,
  ): boolean {
    try {
      commit(update);
      setNotice(success);
      setError("");
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    }
  }
  function openEditor(kind: FormKind, id?: string, presentation?: "proposal") {
    setEditor({ kind, id, ...(presentation ? { presentation } : {}) });
    setDetail(null);
  }
  function openServiceRequestOrder(request: ServiceRequest) {
    const draft = serviceRequestOrderDraft(database!, request);
    setEditor({ kind: "order", clientId: draft.clientId, ...(draft.equipmentId ? { equipmentId: draft.equipmentId } : {}),
      serviceRequest: { id: draft.id, title: draft.title, notes: draft.notes, photoCount: draft.photoCount } });
    setDetail(null);
  }
  /** Depois que a nuvem confirmar a OS, marca o chamado como "OS gerada" com o número da OS. */
  function linkServiceRequestOrder(requestId: string, orderId: string, code: string, saved: Promise<void>) {
    // Se a gravação falhar, o próprio salvamento avisa e descarta a OS; o chamado continua pendente.
    saved.then(async () => {
      try {
        if (!supabase) return;
        const result = await supabase.rpc("update_service_request", { p_id: requestId, p_status: "OS gerada", p_order_id: orderId,
          p_response: `Atendimento agendado na ${code}.` });
        if (result.error) throw result.error;
        setNotice(`${code} gerada e vinculada ao chamado.`);
      } catch (cause) {
        setError(`A ${code} foi salva, mas o chamado não foi atualizado: ${errorMessage(cause)} Clique em "Gerar OS" no chamado para concluir o vínculo.`);
      } finally { setRequestsVersion((version) => version + 1); }
    }, () => undefined);
  }
  /** OS geradas por chamado usam o id do chamado; ao excluir a OS, o chamado volta para análise. */
  async function releaseServiceRequest(orderId: string, code: string) {
    if (!cloud.enabled || !supabase) return;
    const result = await supabase.rpc("update_service_request", { p_id: orderId, p_status: "Em análise", p_order_id: null,
      p_response: `A ${code} foi excluída. Gere uma nova OS para este chamado.` });
    if (result.error && !/não encontrado/i.test(result.error.message)) console.warn("Não foi possível reabrir o chamado.", result.error);
    setRequestsVersion((version) => version + 1);
  }
  function closeEditor(saved = false) {
    if (saved && cloud.enabled && editor && cloud.draftScope) {
      pendingEditorCleanup.current = {
        scope: cloud.draftScope,
        editor,
        targetVersion: cloud.getSaveRequestVersion(),
      };
    } else if (cloud.draftScope) {
      try {
        sessionStorage.removeItem(editorDraftKey(cloud.draftScope));
        sessionStorage.removeItem(
          `alpha-tec.form-draft.v1.${cloud.draftScope}.${editor?.kind}.${editor ? editorRecordKey(editor) : "new"}`,
        );
      } catch (error) {
        console.warn("Não foi possível remover o formulário temporário.", error);
      }
    }
    setEditor(null);
  }
  function quoteStatus(id: string, next: Quote["status"]) {
    act((current) => {
      return changeQuoteStatus(current, id, next, quoteApprovalActor(cloud.userId, cloud.email));
    }, "Situação do orçamento atualizada.");
  }
  function orderActivity(id: string, activity: Activity) {
    commit((current) => appendActivity(current, id, activity));
    setNotice(activity.kind === "Check-out" ? "Check-out registrado e OS finalizada." : `${activity.kind} registrado.`);
    setError("");
  }
  function orderSituationChange(id: string, next: OrderSituation) {
    act((current) => changeOrderSituation(current, id, next), `Situação da OS alterada para ${next}.`);
  }
  function openSalesFromOrder(tab: "nfe" | "nfse", serviceOrderId: string) {
    setDetail(null);
    setSalesStart({ tab, serviceOrderId, nonce: Date.now() });
    setView("sales");
    location.hash = `sales/${tab}`;
  }
  function openSalesFromQuote(tab: "nfe" | "nfse", quoteId: string) {
    setDetail(null);
    setSalesStart({ tab, quoteId, nonce: Date.now() });
    setView("sales");
    location.hash = `sales/${tab}`;
  }
  function printOrder(id: string, technician: boolean) {
    setPrintRequest({ id, technician });
  }
  function cloneOrder(item: Order) {
    let copyId = "";
    if (act((current) => {
      const next = replicateOrder(current, item.id, localDay(), item.time);
      copyId = next.orders.at(-1)!.id;
      return next;
    }, `OS ${item.code} clonada; a execução anterior não foi copiada.`) && copyId) openEditor("order", copyId);
  }
  function orderActions(item: Order): DropdownAction[] {
    const current = orderSituation(item);
    const details = orderBillingDetails(database, item);
    const hasServices = details.items.some((line) => line.kind === "servico") || details.costs.length > 0;
    const hasProducts = details.items.some((line) => line.kind === "produto");
    const invoices = serviceOrderInvoices(database, item.id);
    const pending = pendingBillingValues(database, item);
    const billable = item.status === "Finalizada" && !getOrderDetails(item).archived && pending.products + pending.services > 0;
    const billingHint = item.status !== "Finalizada" ? "finalize a OS" : billable ? undefined : "sem valores";
    const client = database.clients.find((record) => record.id === item.clientId);
    const message = { kind: "os" as const, client, code: item.code, date: item.date, amount: orderValues(details).total };
    return [
      { label: "Abrir OS completa", icon: FileText, onSelect: () => openFullOrder(item.id) },
      { label: "Editar", icon: Pencil, onSelect: () => openEditor("order", item.id) },
      ...(invoices.length ? [{ label: "Estornar contas", icon: Undo2, separatorBefore: true, onSelect: () => {
        const grouped = invoices.some((invoice) => invoice.orders.length > 1);
        if (!window.confirm(`Estornar as contas a receber de ${item.code}? ${grouped ? "O faturamento agrupado com outras OS será cancelado inteiro." : "O faturamento será cancelado internamente."}`)) return;
        act((state) => reverseOrderBilling(state, item.id), `Contas de ${item.code} estornadas.`);
      } }] : []),
      ...(!invoices.length || billable ? [{ label: "Lançar contas", icon: Wallet, separatorBefore: !invoices.length, disabled: !billable,
        hint: billingHint, onSelect: () => { setError(""); setBillingOrderId(item.id); } }] : []),
      ...(cloud.modules.includes("finance") ? [{ label: "Gerar nota de serviço", icon: Receipt, disabled: !hasServices,
        hint: hasServices ? undefined : "sem serviços", onSelect: () => openSalesFromOrder("nfse", item.id) },
      { label: "Gerar nota fiscal", icon: FileText, disabled: !hasProducts,
        hint: hasProducts ? undefined : "sem produtos", onSelect: () => openSalesFromOrder("nfe", item.id) }] : []),
      { label: "Imprimir", icon: Printer, separatorBefore: true, onSelect: () => printOrder(item.id, false) },
      { label: "Imprimir para técnico", icon: Printer, hint: "sem valores", onSelect: () => printOrder(item.id, true) },
      { label: "Clonar", icon: Copy, onSelect: () => cloneOrder(item) },
      { label: "Imprimir etiqueta", icon: Printer, disabled: true, hint: "em breve", onSelect: () => undefined },
      { label: "Enviar por e-mail", icon: Mail, disabled: !client?.email, hint: client?.email ? undefined : "cliente sem e-mail",
        onSelect: () => { location.href = documentMailto(database, message); } },
      { label: "Enviar por WhatsApp", icon: MessageCircle, disabled: !client?.phone, hint: client?.phone ? undefined : "cliente sem telefone",
        onSelect: () => { window.open(documentWhatsapp(database, message), "_blank", "noopener"); } },
      ...(Object.entries(orderSituationGroups) as [OrderStatus, readonly OrderSituation[]][]).flatMap(([group, situations]) =>
        situations.filter((situation) => situation !== current).map((situation, position) => ({
          label: situation, section: position === 0 ? `Mudar situação · ${group}` : undefined,
          onSelect: () => orderSituationChange(item.id, situation),
        }))),
    ];
  }
  const newKind: FormKind =
    view === "clients"
      ? "client"
      : view === "equipment"
        ? "equipment"
        : view === "quotes"
          ? "quote"
          : view === "stock"
            ? stockTab === "services"
              ? "service"
              : "product"
            : "order";
  const newLabel =
    view === "clients"
      ? "Novo cliente"
      : view === "equipment"
        ? "Novo equipamento"
        : view === "quotes"
          ? "Novo orçamento"
          : view === "stock"
            ? stockTab === "services"
              ? "Novo serviço"
              : "Novo produto"
            : "Nova OS";
  const activeOrder =
    detail?.kind === "order"
      ? database.orders.find((item) => item.id === detail.id)
      : undefined;
  const activeQuote =
    detail?.kind === "quote"
      ? database.quotes.find((item) => item.id === detail.id)
      : undefined;

  function openFullOrder(id: string) {
    setDetail(null);
    setExpandedOrderId(id);
    setView("orders");
    location.hash = `orders/${encodeURIComponent(id)}`;
  }
  if (expandedOrderId) {
    const expanded = database.orders.find(
      (item) => item.id === expandedOrderId,
    );
    return (
      <div className="app-shell">
        {expanded ? (
          <OrderWorkspace
            key={expanded.id}
            order={expanded}
            data={database}
            commit={commit}
            draftScope={cloud.draftScope}
            cloudEnabled={cloud.enabled}
            cloudSaveVersion={cloud.saveVersion}
            getSaveRequestVersion={cloud.getSaveRequestVersion}
            onBack={() => navigate("orders")}
            onOpen={openFullOrder}
            onDeleted={releaseServiceRequest}
          />
        ) : (
          <main className="recovery">
            <Empty title="OS não encontrada" />
            <button
              className="button secondary"
              onClick={() => navigate("orders")}
            >
              Voltar às ordens
            </button>
          </main>
        )}
      </div>
    );
  }

  const orderTable = (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Ordem de serviço</th>
            <th>Cliente</th>
            <th>Agendamento</th>
            <th>Técnico</th>
            <th>Prioridade</th>
            <th>Situação</th>
            <th>
              <span className="sr-only">Ações</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {orders.map((item) => (
            <tr key={item.id}>
              <td>
                <button
                  className="record-link"
                  onClick={() => setDetail({ kind: "order", id: item.id })}
                >
                  {item.code}
                  <strong>{item.title}</strong>
                </button>
              </td>
              <td>
                {clientName(item.clientId)}
                <small>{item.type}</small>
              </td>
              <td
                className={
                  orderLastDay(item) < today && item.status !== "Finalizada"
                    ? "overdue"
                    : ""
                }
              >
                {displayDate(item.date)}
                <small>
                  {item.time} · {orderDurationText(item)}
                </small>
              </td>
              <td>
                <span className="technician-avatar">
                  {initials(item.technician)}
                </span>
                {item.technician}
              </td>
              <td>
                <Badge value={item.priority} />
              </td>
              <td>
                <Badge value={orderDisplaySituation(item)} />
                {(() => {
                  const pending = item.status === "Finalizada" ? pendingBillingValues(database, item) : { products: 0, services: 0 };
                  const billed = serviceOrderInvoices(database, item.id).length > 0;
                  return <>
                    {billed && <span className="doc-flag billed" title="Contas lançadas">C</span>}
                    {pending.products + pending.services > 0 && <span className="doc-flag pending" title="Finalizada com contas a lançar">Contas a lançar</span>}
                  </>;
                })()}
              </td>
              <td>
                <div className="row-actions">
                  <button
                    className="icon-button"
                    title="Editar OS"
                    aria-label={`Editar ${item.code}`}
                    onClick={() => openEditor("order", item.id)}
                  >
                    <Pencil size={16} />
                  </button>
                  <DropdownMenu label="Mais ações" accessibleLabel={`Ações da ${item.code}`} triggerIcon={MoreVertical} compact
                    actions={orderActions(item)} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!orders.length && <Empty title="Nenhuma OS encontrada" />}
    </div>
  );

  return (
    <div className="app-shell">
      {navOpen && (
        <button
          className="nav-backdrop"
          aria-label="Fechar menu"
          onClick={() => setNavOpen(false)}
        />
      )}
      <aside className={`sidebar ${navOpen ? "open" : ""}`}>
        <button
          className="brand-button"
          aria-label="Alpha Tec, abrir agenda"
          onClick={() => navigate(homeView)}
        >
          <Brand data={database} />
        </button>
        <div className="workspace-name">
          <span className="workspace-dot" />
          {database.settings.company}
          <small>Assistência técnica</small>
        </div>
        <GroupedNavigation key={view} items={allowedNavigation} value={view}
          onNavigate={navigate} orderCount={activeOrders.length} />
        <div className="sidebar-bottom">
          <div className="local-status">
            <span />
            {cloud.enabled
              ? cloud.syncState === "saving"
                ? "Salvando na nuvem"
                : cloud.syncState === "loading"
                  ? "Atualizando dados"
                : cloud.syncState === "synced"
                  ? "Nuvem sincronizada"
                  : "Supabase seguro"
              : "Ambiente local"}{" "}
            <b>{cloud.enabled ? "beta" : "v0.3"}</b>
          </div>
          {cloud.enabled && cloud.role === "owner" && Capacitor.isNativePlatform() && (
            <button
              className="button secondary"
              type="button"
              onClick={() => {
                localStorage.setItem(apkViewKey, "tecnico");
                location.assign(switchPortalUrl(location.href, true));
              }}
            >
              Abrir modo técnico
            </button>
          )}
          <button
            className="user-profile"
            onClick={() =>
              cloud.enabled ? void cloud.signOut() : navigate("settings")
            }
          >
            <span className="profile-avatar">AT</span>
            <span>
              <strong>
                {cloud.enabled ? cloud.email : database.settings.company}
              </strong>
              <small>{cloud.enabled ? `${cloud.role ? roleLabels[cloud.role] : ""} · Sair da conta` : "Minha empresa"}</small>
            </span>
            {cloud.enabled ? <X size={16} /> : <Settings size={16} />}
          </button>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-title">
            <button
              className="icon-button mobile-menu"
              title="Abrir menu"
              aria-label="Abrir menu"
              onClick={() => setNavOpen(true)}
            >
              <Menu size={21} />
            </button>
            <span>Gestão de serviços</span>
            <ChevronRight size={14} />
            <strong>{title}</strong>
          </div>
          <div className="topbar-right">
            <span className="local-badge">
              <span />
              {cloud.enabled
                ? cloud.syncState === "saving"
                  ? "Salvando…"
                  : cloud.syncState === "loading"
                    ? "Atualizando…"
                  : cloud.syncState === "synced"
                    ? "Sincronizado"
                    : "Supabase"
                : "Dados locais"}
            </span>
            <span className="topbar-date">
              {todayDate.toLocaleDateString("pt-BR", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              })}
            </span>
            {!Capacitor.isNativePlatform() && <AppDownload />}
            <NotificationBell notifications={notifications} states={notificationState.states} error={notificationState.error}
              onDismissError={notificationState.dismissError} onOpen={openNotification} onMarkRead={notificationState.markRead}
              onMarkUnread={notificationState.markUnread} onDismiss={notificationState.dismiss} />
            {platformAdmin && <a className="icon-button" href="/?plataforma=1" title="Painel da plataforma" aria-label="Painel da plataforma">
              <ShieldCheck size={19} />
            </a>}
            <button type="button" className={`icon-button topbar-gear${view === "preferences" ? " active" : ""}`}
              title="Preferências" aria-label="Preferências" onClick={() => navigate("preferences")}>
              <Settings size={19} />
            </button>
            <span className="profile-avatar small">AT</span>
          </div>
        </header>
        <main className="main-content">
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                ALPHA TEC /{" "}
                {view === "preferences"
                  ? "SISTEMA / PREFERÊNCIAS"
                  : view === "settings"
                  ? "EMPRESA"
                  : view === "reports"
                    ? "GESTÃO / RELATÓRIOS"
                    : "PAINEL OPERACIONAL"}
              </div>
              <h1>{title}</h1>
              <p>
                {view === "agenda"
                  ? todayDate.toLocaleDateString("pt-BR", {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                    })
                  : view === "orders"
                    ? `${activeOrders.length} atendimentos em aberto`
                    : view === "clients"
                      ? `${database.clients.length} clientes cadastrados`
                      : view === "equipment"
                        ? `${database.equipmentModels.length} equipamentos cadastrados`
                        : view === "stock"
                          ? `${database.products.length} produtos · ${database.services.length} serviços`
                          : view === "quotes"
                            ? `${database.quotes.length} propostas registradas`
                            : view === "reports"
                              ? "Indicadores operacionais e exportação de dados"
                              : view === "requests"
                                ? "Chamados abertos pelas academias pelo QR code dos equipamentos"
                                : database.settings.company}
              </p>
            </div>
            {view !== "settings" && view !== "preferences" && view !== "reports" && view !== "questionnaires" && view !== "finance" && view !== "sales" && view !== "equipment" && view !== "requests" &&
              (view !== "stock" || stockTab === "products" || stockTab === "services") && (
              <button
                className="button primary"
                onClick={() => openEditor(newKind)}
              >
                <Plus size={18} />
                {newLabel}
              </button>
            )}
          </div>
          {updateAvailable && (
            <div className="error-message global-error" role="status">
              <RefreshCw size={19} />
              <span>Uma nova versão do sistema foi publicada. Atualize para continuar com as regras mais recentes.</span>
              <button type="button" className="button primary" onClick={() => location.reload()}>Atualizar agora</button>
            </div>
          )}
          {cloud.error && (
            <div className="error-message global-error" role="alert">
              <TriangleAlert size={19} />
              <span>{cloud.error}</span>
              <button className="icon-button" title="Fechar aviso de sincronização"
                aria-label="Fechar aviso de sincronização" onClick={cloud.dismissError}>
                <X size={18} />
              </button>
            </div>
          )}
          {error && (
            <div className="error-message global-error" role="alert">
              <TriangleAlert size={19} />
              <span>{error}</span>
              <button
                className="icon-button"
                title="Fechar aviso"
                aria-label="Fechar aviso"
                onClick={() => setError("")}
              >
                <X size={18} />
              </button>
            </div>
          )}
          {(view === "agenda" || view === "orders") && (
            <section className="metric-strip" aria-label="Resumo operacional">
              {metricItems.map((item) => (
                <button
                  className="metric"
                  key={item.label}
                  onClick={() => navigate(item.destination)}
                >
                  <span className={`metric-icon ${item.color}`}>
                    <item.icon size={20} strokeWidth={1.7} />
                  </span>
                  <span>
                    <small>{item.label}</small>
                    <strong>{String(item.value).padStart(2, "0")}</strong>
                  </span>
                  <ArrowRight size={16} />
                </button>
              ))}
            </section>
          )}
          {view !== "settings" && view !== "preferences" && view !== "reports" && view !== "questionnaires" && view !== "finance" && view !== "sales" && (
            <section className="module-section">
              <div className="module-toolbar">
                <label className="search-field">
                  <Search size={17} />
                  <input
                    aria-label={`Buscar em ${title}`}
                    type="search"
                    placeholder="Buscar..."
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
                <div className="toolbar-filters">
                  {view === "clients" && (
                    <select className="client-filter" aria-label="Filtrar categoria de clientes"
                      value={clientCategory} onChange={(event) => setClientCategory(event.target.value)}>
                      <option value="">Todas as categorias</option>
                      {clientReportOptions(database.clients, "Categoria").map(({ key, label }) => (
                        <option key={key} value={key}>{label}</option>
                      ))}
                    </select>
                  )}
                  {(view === "orders" || view === "agenda") && (
                    <label className="select-filter">
                      <SlidersHorizontal size={15} />
                      <select
                        aria-label="Filtrar situação da OS"
                        value={statusFilter}
                        onChange={(event) =>
                          setStatusFilter(event.target.value)
                        }
                      >
                        <option value="Todos">Todas as situações</option>
                        {(Object.entries(orderSituationGroups) as [OrderStatus, readonly OrderSituation[]][]).map(([group, situations]) => (
                          <optgroup key={group} label={group}>
                            <option value={`status:${group}`}>{group} (todas)</option>
                            {situations.map((value) => <option key={value} value={value}>{value}</option>)}
                          </optgroup>
                        ))}
                        {view === "orders" && <option>Canceladas</option>}
                        {view === "orders" && <option>Arquivadas</option>}
                      </select>
                    </label>
                  )}
                  {(view === "agenda" ||
                    view === "orders") && (
                    <select
                      aria-label="Filtrar cliente"
                      className="client-filter"
                      value={clientFilter}
                      onChange={(event) => setClientFilter(event.target.value)}
                    >
                      <option value="">Todos os clientes</option>
                      {database.clients.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  )}
                  {view === "quotes" && (
                    <select
                      aria-label="Filtrar situação do orçamento"
                      value={statusFilter}
                      onChange={(event) => setStatusFilter(event.target.value)}
                    >
                      <option value="Todos">Todas as situações</option>
                      {["Rascunho", "Enviado", "Aprovado", "Recusado"].map(
                        (value) => (
                          <option key={value}>{value}</option>
                        ),
                      )}
                    </select>
                  )}
                  {view === "agenda" && (
                    <div
                      className="segments"
                      aria-label="Visualização da agenda"
                    >
                      <button
                        className={agendaMode === "calendar" ? "selected" : ""}
                        aria-pressed={agendaMode === "calendar"}
                        onClick={() => setAgendaMode("calendar")}
                        title="Calendário"
                      >
                        <CalendarDays size={16} />
                        Calendário
                      </button>
                      <button
                        className={agendaMode === "list" ? "selected" : ""}
                        aria-pressed={agendaMode === "list"}
                        onClick={() => setAgendaMode("list")}
                        title="Lista"
                      >
                        <LayoutList size={16} />
                        Lista
                      </button>
                    </div>
                  )}
                  {view === "stock" && stockTab === "products" && (
                    <label className="select-filter">
                      <SlidersHorizontal size={15} />
                      <select
                        aria-label="Filtrar estoque"
                        value={statusFilter}
                        onChange={(event) =>
                          setStatusFilter(event.target.value)
                        }
                      >
                        <option>Todos</option>
                        <option>Baixo estoque</option>
                      </select>
                    </label>
                  )}
                </div>
              </div>
              {view === "agenda" && agendaMode === "calendar" && (
                <>
                  <div className="calendar-toolbar">
                    <div>
                      <div className="calendar-navigation">
                        <button
                          className="icon-button"
                          title="Período anterior"
                          aria-label="Período anterior"
                          onClick={() => calendar.current?.getApi().prev()}
                        >
                          <ChevronLeft size={18} />
                        </button>
                        <button
                          className="icon-button"
                          title="Próximo período"
                          aria-label="Próximo período"
                          onClick={() => calendar.current?.getApi().next()}
                        >
                          <ChevronRight size={18} />
                        </button>
                      </div>
                      <h2>{calendarTitle}</h2>
                      <button
                        className="button today-button"
                        onClick={() => calendar.current?.getApi().today()}
                      >
                        Hoje
                      </button>
                    </div>
                    <div className="segments">
                      <button
                        className={
                          calendarView === "dayGridMonth" ? "selected" : ""
                        }
                        onClick={() => {
                          calendar.current?.getApi().changeView("dayGridMonth");
                          setCalendarView("dayGridMonth");
                        }}
                      >
                        Mês
                      </button>
                      <button
                        className={
                          calendarView === "timeGridWeek" ? "selected" : ""
                        }
                        onClick={() => {
                          calendar.current?.getApi().changeView("timeGridWeek");
                          setCalendarView("timeGridWeek");
                        }}
                      >
                        Semana
                      </button>
                      <button
                        className={
                          calendarView === "timeGridDay" ? "selected" : ""
                        }
                        onClick={() => {
                          calendar.current?.getApi().changeView("timeGridDay");
                          setCalendarView("timeGridDay");
                        }}
                      >
                        Dia
                      </button>
                    </div>
                  </div>
                  <div className="calendar-surface">
                    <FullCalendar
                      ref={calendar}
                      plugins={[
                        dayGridPlugin,
                        timeGridPlugin,
                        interactionPlugin,
                      ]}
                      locale={ptBrLocale}
                      initialView={calendarView}
                      headerToolbar={false}
                      firstDay={1}
                      height="auto"
                      dayMaxEvents={3}
                      fixedWeekCount={false}
                      allDaySlot={false}
                      slotMinTime="06:00:00"
                      slotMaxTime="22:00:00"
                      nowIndicator
                      eventTimeFormat={{
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: false,
                      }}
                      datesSet={(event) => setCalendarTitle(event.view.title)}
                      editable
                      eventDurationEditable={false}
                      eventDragStart={() => setCalendarHover(null)}
                      eventDrop={(info) => {
                        const start = info.event.start;
                        const pad = (value: number) => String(value).padStart(2, "0");
                        if (!start) return info.revert();
                        const { orderId, dayIndex } = info.event.extendedProps as { orderId: string; dayIndex: number };
                        // Arrastar uma réplica (2º dia em diante) move a OS inteira mantendo a mesma distância.
                        const date = shiftDay(`${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`, -dayIndex);
                        const time = `${pad(start.getHours())}:${pad(start.getMinutes())}`;
                        const order = database.orders.find((item) => item.id === orderId);
                        try {
                          const saved = commit((current) => rescheduleOrder(current, orderId, date, time));
                          setNotice(`${order?.code ?? "OS"} reagendada para ${date.split("-").reverse().join("/")} às ${time}.`);
                          setError("");
                          void Promise.resolve(saved).catch((cause: unknown) => setError(errorMessage(cause)));
                        } catch (cause) {
                          info.revert();
                          setError(errorMessage(cause));
                        }
                      }}
                      eventMouseEnter={(info) => {
                        const rect = info.el.getBoundingClientRect();
                        setCalendarHover({ id: info.event.extendedProps.orderId as string, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom });
                      }}
                      eventMouseLeave={() => setCalendarHover(null)}
                      events={orders.flatMap((item) => {
                        const occurrences = orderOccurrences(item);
                        return occurrences.map((slot) => ({
                          id: slot.index ? `${item.id}@${slot.index}` : item.id,
                          title: occurrences.length > 1 ? `${item.title} (dia ${slot.index + 1}/${occurrences.length})` : item.title,
                          editable: item.status !== "Finalizada",
                          start: new Date(slot.start),
                          end: new Date(slot.end),
                          extendedProps: { clientName: clientName(item.clientId), orderId: item.id, dayIndex: slot.index },
                          classNames: [
                            `event-${item.status === "Finalizada" ? "done" : item.status === "Em atendimento" ? "active" : item.priority === "Alta" ? "urgent" : "open"}`,
                            ...(slot.index ? ["event-continuation"] : []),
                          ],
                        }));
                      })}
                      dateClick={(event) => {
                        const time = event.dateStr.includes("T")
                          ? event.dateStr.slice(11, 16)
                          : "09:00";
                        setEditor({
                          kind: "order",
                          date: event.dateStr.slice(0, 10),
                          time,
                        });
                      }}
                      eventClick={(event) => {
                        setCalendarHover(null);
                        setDetail({ kind: "order", id: event.event.extendedProps.orderId as string });
                      }}
                      eventContent={(event) => (
                        <div className="calendar-event-content">
                          <span>{event.timeText}</span>
                          <div className="calendar-event-details">
                            <strong>{event.event.title}</strong>
                            <small>{event.event.extendedProps.clientName}</small>
                          </div>
                        </div>
                      )}
                    />
                    {calendarHover && <CalendarHover data={database} anchor={calendarHover} />}
                  </div>
                  <div className="calendar-footer">
                    <div className="legend">
                      <span>
                        <i className="legend-red" />
                        Aberta
                      </span>
                      <span>
                        <i className="legend-blue" />
                        Em atendimento
                      </span>
                      <span>
                        <i className="legend-green" />
                        Finalizada
                      </span>
                    </div>
                    <span>{orders.length} ordens no filtro</span>
                  </div>
                </>
              )}
              {(view === "orders" ||
                (view === "agenda" && agendaMode === "list")) &&
                orderTable}
              {view === "clients" && (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Cliente</th>
                        <th>Contato</th>
                        <th>Endereço</th>
                        <th>Grupo</th>
                        <th>Situação</th>
                        <th>
                          <span className="sr-only">Ações</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {clients.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <div className="client-cell">
                              <span className="client-avatar">
                                {initials(item.name)}
                              </span>
                              <button
                                className="record-link"
                                onClick={() => setClientEquipmentId(item.id)}
                              >
                                <strong>{item.name}</strong>
                                <small>
                                  {item.document || "CPF/CNPJ não informado"}
                                </small>
                              </button>
                            </div>
                          </td>
                          <td>
                            {item.phone || "—"}
                            <small>{item.email}</small>
                          </td>
                          <td>{item.address || "—"}</td>
                          <td>
                            <span className="tag">{item.group}</span>
                          </td>
                          <td>
                            <Badge value={item.active ? "Ativo" : "Inativo"} />
                          </td>
                          <td>
                            <DropdownMenu accessibleLabel={`Mais ações: ${item.name}`} actions={[
                              { label: "Vincular equipamento / histórico", icon: Wrench,
                                onSelect: () => setClientEquipmentId(item.id) },
                            ]} />
                            <button
                              className="icon-button"
                              title="Editar cliente"
                              aria-label={`Editar ${item.name}`}
                              onClick={() => openEditor("client", item.id)}
                            >
                              <Pencil size={16} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!clients.length && (
                    <Empty title="Nenhum cliente encontrado">
                      <button
                        className="button secondary"
                        onClick={() => openEditor("client")}
                      >
                        <Plus size={16} />
                        Novo cliente
                      </button>
                    </Empty>
                  )}
                </div>
              )}
              {view === "equipment" && (
                <EquipmentBrandCatalog data={database} commit={commit} query={query} />
              )}
              {view === "stock" && (
                <>
                  <div
                    className="module-tabs"
                    role="tablist"
                    aria-label="Estoque"
                  >
                    <button
                      role="tab"
                      aria-selected={stockTab === "products"}
                      className={stockTab === "products" ? "active" : ""}
                      onClick={() => {
                        setStockTab("products");
                        setQuery("");
                        setStatusFilter("Todos");
                      }}
                    >
                      Produtos <span>{database.products.length}</span>
                    </button>
                    <button
                      role="tab"
                      aria-selected={stockTab === "services"}
                      className={stockTab === "services" ? "active" : ""}
                      onClick={() => {
                        setStockTab("services");
                        setQuery("");
                      }}
                    >
                      Serviços <span>{database.services.length}</span>
                    </button>
                    <button
                      role="tab"
                      aria-selected={stockTab === "movements"}
                      className={stockTab === "movements" ? "active" : ""}
                      onClick={() => {
                        setStockTab("movements");
                        setQuery("");
                      }}
                    >
                      Movimentações <span>{database.movements.length}</span>
                    </button>
                    <button
                      role="tab"
                      aria-selected={stockTab === "locations"}
                      className={stockTab === "locations" ? "active" : ""}
                      onClick={() => {
                        setStockTab("locations");
                        setQuery("");
                      }}
                    >
                      Saldos por depósito
                    </button>
                    <button
                      role="tab"
                      aria-selected={stockTab === "inventory"}
                      className={stockTab === "inventory" ? "active" : ""}
                      onClick={() => {
                        setStockTab("inventory");
                        setQuery("");
                      }}
                    >
                      Inventário físico <span>{database.inventory!.counts.length}</span>
                    </button>
                  </div>
                  {stockTab === "products" && (
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Produto</th>
                            <th>Código</th>
                            <th>Preço</th>
                            <th>Custo médio</th>
                            <th>Físico</th>
                            <th>Reservado</th>
                            <th>Disponível</th>
                            <th>Mínimo</th>
                            <th>Situação</th>
                            <th>
                              <span className="sr-only">Ações</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {products.map((item) => (
                            <tr key={item.id}>
                              <td>
                                <button
                                  className="record-link"
                                  onClick={() => openEditor("product", item.id)}
                                >
                                  <strong>{item.name}</strong>
                                </button>
                              </td>
                              <td className="mono">{item.code}</td>
                              <td>{currency(item.price)}</td>
                              <td>{currency(item.cost)}</td>
                              <td>
                                <b
                                  className={`stock-number ${stockLocationBalance(database, item.id, database.inventory!.defaultLocationId) <= item.minimum ? "overdue" : ""}`}
                                >
                                  {stockLocationBalance(database, item.id, database.inventory!.defaultLocationId)}
                                </b>
                              </td>
                              <td>{stockReserved(database, item.id, database.inventory!.defaultLocationId)}</td>
                              <td>{stockAvailable(database, item.id, database.inventory!.defaultLocationId)}</td>
                              <td>{item.minimum}</td>
                              <td>
                                <Badge
                                  value={
                                    stockAvailable(database, item.id, database.inventory!.defaultLocationId) === 0
                                      ? "Sem estoque"
                                      : stockAvailable(database, item.id, database.inventory!.defaultLocationId) <= item.minimum
                                        ? "Estoque baixo"
                                        : "Disponível"
                                  }
                                />
                              </td>
                              <td>
                                <div className="row-actions">
                                  <DropdownMenu accessibleLabel={`Mais ações: ${item.name}`} actions={[
                                    { label: "Movimentar estoque", icon: ArrowRightLeft,
                                      onSelect: () => setEditor({ kind: "movement", id: item.id }) },
                                    { label: "Registrar contagem física", icon: ClipboardCheck,
                                      onSelect: () => setInventoryProductId(item.id) },
                                  ]} />
                                  <button
                                    className="icon-button"
                                    aria-label={`Editar ${item.code}`}
                                    title="Editar produto"
                                    onClick={() =>
                                      openEditor("product", item.id)
                                    }
                                  >
                                    <Pencil size={16} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {!products.length && (
                        <Empty title="Nenhum produto encontrado" />
                      )}
                    </div>
                  )}
                  {stockTab === "services" && (
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Serviço</th>
                            <th>Valor</th>
                            <th>
                              <span className="sr-only">Ações</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {database.services
                            .filter((item) => matches(item.name))
                            .map((item) => (
                              <tr key={item.id}>
                                <td>
                                  <button
                                    className="record-link"
                                    onClick={() =>
                                      openEditor("service", item.id)
                                    }
                                  >
                                    <strong>{item.name}</strong>
                                  </button>
                                </td>
                                <td>{currency(item.price)}</td>
                                <td>
                                  <button
                                    className="icon-button"
                                    title="Editar serviço"
                                    aria-label={`Editar ${item.name}`}
                                    onClick={() =>
                                      openEditor("service", item.id)
                                    }
                                  >
                                    <Pencil size={16} />
                                  </button>
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                      {!database.services.filter((item) => matches(item.name))
                        .length && <Empty title="Nenhum serviço encontrado" />}
                    </div>
                  )}
                  {stockTab === "movements" && (
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Data</th>
                            <th>Depósito</th>
                            <th>Produto</th>
                            <th>Tipo</th>
                            <th>Quantidade</th>
                            <th>Saldo após</th>
                            <th>Motivo</th>
                          </tr>
                        </thead>
                        <tbody>
                          {database.movements
                            .filter((item) =>
                              matches(
                                database.products.find(
                                  (product) => product.id === item.productId,
                                )?.name ?? "",
                                item.reason,
                              ),
                            )
                            .map((item) => (
                              <tr key={item.id}>
                                <td>
                                  {new Date(item.at).toLocaleString("pt-BR")}
                                </td>
                                <td>{database.inventory!.locations.find((location) => location.id === item.locationId)?.name ?? "—"}</td>
                                <td>
                                  {
                                    database.products.find(
                                      (product) =>
                                        product.id === item.productId,
                                    )?.name
                                  }
                                </td>
                                <td>
                                  <Badge
                                    value={item.source?.type === "inventory"
                                      ? "Inventário"
                                    : item.source?.type === "saleReversal"
                                      ? "Estorno de venda"
                                      : item.source?.type === "sale"
                                        ? "Venda"
                                    : item.source?.type === "consumptionReversal"
                                      ? "Estorno de OS"
                                    : item.delta > 0 ? "Entrada" : "Saída"}
                                  />
                                </td>
                                <td
                                  className={item.delta < 0 ? "overdue" : item.delta > 0 ? "positive" : ""}
                                >
                                  {item.delta > 0 ? "+" : ""}
                                  {item.delta}
                                </td>
                                <td>{item.balance}</td>
                                <td>{item.reason}</td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                      {!database.movements.filter((item) =>
                        matches(
                          database.products.find(
                            (product) => product.id === item.productId,
                          )?.name ?? "",
                          item.reason,
                        ),
                      ).length && (
                        <Empty title="Nenhuma movimentação encontrada" />
                      )}
                    </div>
                  )}
                  {stockTab === "locations" && (
                    <div className="table-scroll">
                      <p>Depósito padrão: {database.inventory!.locations.find((location) =>
                        location.id === database.inventory!.defaultLocationId)?.name}. Compras recebidas e consumo de OS usam este depósito.</p>
                      <table>
                        <thead><tr><th>Depósito</th><th>Produto</th><th>Físico</th><th>Reservado em OS</th><th>Disponível</th></tr></thead>
                        <tbody>{database.inventory!.locations.flatMap((location) =>
                          database.products.filter((item) => matches(item.name, item.code)).map((item) => (
                            <tr key={`${location.id}:${item.id}`}><td>{location.name}{location.id === database.inventory!.defaultLocationId ? " · Padrão" : ""}</td>
                              <td>{item.name} · {item.code}</td>
                              <td>{stockLocationBalance(database, item.id, location.id)}</td>
                              <td>{stockReserved(database, item.id, location.id)}</td>
                              <td>{stockAvailable(database, item.id, location.id)}</td>
                            </tr>
                          )),
                        )}</tbody>
                      </table>
                    </div>
                  )}
                  {stockTab === "inventory" && (
                    <div className="table-scroll">
                      <p>As contagens registram o saldo do sistema, a quantidade encontrada e a justificativa. Divergências geram ajustes vinculados ao histórico de estoque.</p>
                      <table>
                        <thead>
                          <tr>
                            <th>Data</th>
                            <th>Produto</th>
                            <th>Depósito</th>
                            <th>Saldo sistema</th>
                            <th>Contagem física</th>
                            <th>Ajuste</th>
                            <th>Justificativa</th>
                          </tr>
                        </thead>
                        <tbody>
                          {database.inventory!.counts.map((item) => (
                            <tr key={item.id}>
                              <td>{new Date(item.at).toLocaleString("pt-BR")}</td>
                              <td>{database.products.find((product) => product.id === item.productId)?.name ?? "Produto removido"}</td>
                              <td>{database.inventory!.locations.find((location) => location.id === item.locationId)?.name ?? "Depósito removido"}</td>
                              <td>{item.systemQuantity}</td>
                              <td>{item.countedQuantity}</td>
                              <td className={item.countedQuantity < item.systemQuantity ? "overdue" : item.countedQuantity > item.systemQuantity ? "positive" : ""}>
                                {item.countedQuantity > item.systemQuantity ? "+" : ""}{item.countedQuantity - item.systemQuantity}
                              </td>
                              <td>{item.reason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {!database.inventory!.counts.length && (
                        <Empty title='Nenhuma contagem registrada. Use "Contagem física" no produto para iniciar.' />
                      )}
                    </div>
                  )}
                </>
              )}
              {view === "quotes" && (
                <>
                <AssemblyImportPanel data={database} commit={commit} mode="quote" onOpenQuote={(id) => setDetail({ kind: "quote", id })} />
                <QuoteTable
                  data={database}
                  quotes={quotes}
                  onOpen={(id) => setDetail({ kind: "quote", id })}
                  onEdit={(id) => openEditor("quote", id)}
                />
                </>
              )}
              {(view !== "agenda" || agendaMode === "list") && (
                <div className="table-footer">
                  <span>
                    {view === "clients"
                      ? clients.length
                      : view === "equipment"
                        ? catalogRows(database, query, false).length
                        : view === "quotes"
                          ? quotes.length
                          : view === "stock"
                            ? stockTab === "products"
                              ? products.length
                              : stockTab === "services"
                                ? database.services.filter((item) =>
                                    matches(item.name),
                                  ).length
                                : stockTab === "movements"
                                  ? database.movements.filter((item) =>
                                    matches(
                                      database.products.find(
                                        (product) =>
                                          product.id === item.productId,
                                      )?.name ?? "",
                                      item.reason,
                                    ),
                                  ).length
                                  : stockTab === "inventory"
                                    ? database.inventory!.counts.length
                                    : database.inventory!.locations.length
                            : orders.length}{" "}
                    registros
                    {view === "quotes" && preferenceToggle(database.settings.preferences, "propostas.exibirTotais") &&
                      <> · Total {currency(quotes.reduce((sum, item) => sum + total(item), 0))}</>}
                    {view === "orders" && preferenceToggle(database.settings.preferences, "os.exibirTotais") &&
                      <> · Total {currency(orders.reduce((sum, item) => sum + orderValues(orderBillingDetails(database, item)).total, 0))}</>}
                  </span>
                  <span>Alpha Tec</span>
                </div>
              )}
            </section>
          )}
          {view === "agenda" && (
            <section className="agenda-bottom">
              <div className="today-agenda">
                <div className="section-heading">
                  <h2>
                    Atendimentos de hoje <span>{todayOrders.length}</span>
                  </h2>
                  <button
                    className="text-button"
                    onClick={() => navigate("orders")}
                  >
                    Ver ordens <ArrowRight size={15} />
                  </button>
                </div>
                {todayOrders.length ? (
                  todayOrders
                    .sort((first, second) =>
                      first.time.localeCompare(second.time),
                    )
                    .map((item) => (
                      <button
                        className="today-order"
                        key={item.id}
                        onClick={() =>
                          setDetail({ kind: "order", id: item.id })
                        }
                      >
                        <span className="appointment-time">{item.time}</span>
                        <span className="appointment-line" />
                        <span className="appointment-info">
                          <strong>{item.title}</strong>
                          <small>{clientName(item.clientId)}</small>
                        </span>
                        <Badge value={item.status} />
                        <ChevronRight size={16} />
                      </button>
                    ))
                ) : (
                  <Empty title="Nenhum atendimento em aberto hoje" />
                )}
              </div>
              <div className="stock-attention">
                <div className="section-heading">
                  <h2>
                    <TriangleAlert size={17} />
                    Reposição de peças
                  </h2>
                  <button
                    className="text-button"
                    onClick={() => navigate("stock")}
                    title="Ver estoque"
                    aria-label="Ver estoque"
                  >
                    <ArrowRight size={17} />
                  </button>
                </div>
                {lowStock.length ? (
                  lowStock.slice(0, 3).map((item) => (
                    <button
                      key={item.id}
                      className="stock-alert-row"
                      onClick={() =>
                        setEditor({ kind: "movement", id: item.id })
                      }
                    >
                      <span>
                        <strong>{item.name}</strong>
                        <small>Mínimo: {item.minimum} un.</small>
                      </span>
                      <b>
                        {item.stock}
                        <small>un.</small>
                      </b>
                    </button>
                  ))
                ) : (
                  <div className="stock-ok">
                    <CircleCheck size={24} />
                    <span>Estoque acima do mínimo</span>
                  </div>
                )}
              </div>
            </section>
          )}
          {view === "reports" && (
            <Suspense fallback={<div className="report-loading">Carregando relatórios…</div>}>
              <ReportsPanel
                data={database}
                commit={commit}
                onOpenOrder={openFullOrder}
                onSuccess={setNotice}
                onError={setError}
              />
            </Suspense>
          )}
          {view === "finance" && <Suspense fallback={<p role="status">Carregando financeiro…</p>}>
            <FinancePanel data={database} commit={commit} onSuccess={setNotice} onOpenOrder={openFullOrder}
              approvalActor={{ userId: cloud.userId, name: cloud.email, role: cloud.role }}
              initialTab={financeTabFromHash(location.hash)} />
          </Suspense>}
          {view === "sales" && <Suspense fallback={<p role="status">Carregando vendas…</p>}>
            <SalesPanel key={salesStart?.nonce ?? "sales"} data={database} commit={commit} onOpenServiceOrder={openFullOrder}
              finance={cloud.modules.includes("finance")}
              initialTab={salesTabFromHash()} serviceOrderStart={salesStart ?? undefined}
              onCreateProposal={() => openEditor("quote", undefined, "proposal")}
              onOpenProposal={(id) => { setError(""); setDetail({ kind: "quote", id, presentation: "proposal" }); }}
              onEditProposal={(id) => openEditor("quote", id, "proposal")} />
          </Suspense>}
          {view === "questionnaires" && <QuestionnaireCatalog data={database} commit={commit} onSuccess={setNotice} />}
          {view === "requests" && <Suspense fallback={<p role="status">Carregando chamados…</p>}>
            <ServiceRequestsPanel data={database} cloud={cloud.enabled} reloadVersion={requestsVersion}
              onSuccess={setNotice} onOpenOrder={openFullOrder} onCreateOrder={openServiceRequestOrder}
              onChanged={() => setRequestsVersion((version) => version + 1)} />
          </Suspense>}
          {view === "settings" && (
            <SettingsPanel
              data={database}
              commit={commit}
              onSuccess={setNotice}
              onError={setError}
              cloud={cloud.enabled}
              role={cloud.role}
              initialCategory={hashSegment("settings")}
              onOpenFiscal={() => { location.hash = "finance/fiscal"; }}
            />
          )}
          {view === "preferences" && <Suspense fallback={<p role="status">Carregando preferências…</p>}>
            <PreferencesPanel data={database} commit={commit} onSuccess={setNotice}
              initialCategory={hashSegment("preferences")} canEdit={!cloud.enabled || cloud.role === "owner"} />
          </Suspense>}
        </main>
        <footer className="workspace-footer">
          <span>ALPHA TEC</span>
          <span>Gestão de assistência técnica</span>
        </footer>
      </div>
      {notice && (
        <div className="toast" role="status">
          <CircleCheck size={19} />
          {notice}
          <button
            className="icon-button"
            title="Fechar confirmação"
            aria-label="Fechar confirmação"
            onClick={() => setNotice("")}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {editor &&
        (editor.kind === "movement" ? (
          <MovementModal
            data={database}
            productId={editor.id!}
            onClose={() => setEditor(null)}
            onSave={(delta, reason) => {
              commit((current) =>
                moveStock(current, editor.id!, delta, reason),
              );
              setNotice("Movimentação registrada.");
            }}
          />
        ) : (
          <EditorModal
            key={`${editor.kind}-${editor.id ?? editor.serviceRequest?.id ?? editor.date ?? "new"}`}
            editor={editor}
            data={database}
            commit={commit}
            draftScope={cloud.draftScope}
            onClose={closeEditor}
            onSuccess={setNotice}
            onOrderSaved={linkServiceRequestOrder}
            onClientEquipment={(id) => { closeEditor(); setClientEquipmentId(id); }}
          />
        ))}
      {inventoryProductId && (
        <InventoryCountModal
          data={database}
          productId={inventoryProductId}
          onClose={() => setInventoryProductId(null)}
          onSave={(locationId, quantity, reason) => {
            const productId = inventoryProductId;
            const difference = quantity - stockLocationBalance(database, productId, locationId);
            commit((current) => countStock(current, productId, locationId, quantity, reason));
            setNotice(difference
              ? `Contagem registrada; ajuste de ${difference > 0 ? "+" : ""}${difference} unidade(s).`
              : "Contagem sem divergência registrada no histórico.");
          }}
        />
      )}
      {database.clients.find((client) => client.id === clientEquipmentId) && <ClientEquipment
        key={clientEquipmentId}
        client={database.clients.find((client) => client.id === clientEquipmentId)!}
        data={database}
        commit={commit}
        companyId={cloud.enabled ? cloud.companyId : null}
        onClose={() => setClientEquipmentId("")}
        onEdit={() => { const id = clientEquipmentId; setClientEquipmentId(""); openEditor("client", id); }}
        onEditUnit={(id) => { setClientEquipmentId(""); openEditor("equipment", id); }}
        onCreateTask={(equipmentId) => {
          setEditor({ kind: "order", clientId: clientEquipmentId, equipmentId });
          setClientEquipmentId("");
        }}
        onOpenOrder={(id) => { setClientEquipmentId(""); openFullOrder(id); }}
      />}
      {activeOrder && (
        <OrderDetail
          order={activeOrder}
          data={database}
          error={error}
          onClose={() => setDetail(null)}
          onEdit={() => openEditor("order", activeOrder.id)}
          onActivity={(activity) => orderActivity(activeOrder.id, activity)}
          onSituation={(next) => orderSituationChange(activeOrder.id, next)}
          onMore={() => openFullOrder(activeOrder.id)}
        />
      )}
      {billingOrderId && (() => {
        const target = database.orders.find((item) => item.id === billingOrderId);
        if (!target) return null;
        return <OrderBillingModal data={database} order={target} commit={commit} onClose={() => setBillingOrderId("")}
          onBilled={(message) => { setBillingOrderId(""); setError(""); setNotice(message); }} />;
      })()}
      {printRequest && (() => {
        const target = database.orders.find((item) => item.id === printRequest.id);
        if (!target) return null;
        const settings = database.settings.reportSettings;
        const printData = printRequest.technician
          ? { ...database, settings: { ...database.settings, reportSettings: { ...settings, sections: { ...settings.sections, values: false, quotes: false } } } }
          : database;
        return <div className="order-list-print"><OrderPrintable order={target} data={printData} details={getOrderDetails(target)} /></div>;
      })()}
      {activeQuote && (
        <QuoteDetail
          quote={activeQuote}
          data={database}
          error={error}
          isProposal={detail?.presentation === "proposal"}
          onClose={() => setDetail(null)}
          onEdit={() => openEditor("quote", activeQuote.id, detail?.presentation)}
          onStatus={(next) => quoteStatus(activeQuote.id, next)}
          onConvertSale={() => {
            act((current) => convertQuoteToSalesOrder(current, activeQuote.id),
              "Pedido de venda criado em rascunho. Confirme o pedido para baixar o estoque.");
          }}
          onGenerateInvoice={cloud.modules.includes("finance") ? openSalesFromQuote : undefined}
          onOpenSales={() => {
            setDetail(null);
            setView("sales");
            location.hash = "sales/orders";
          }}
          onConvert={async () => {
            let generated = "";
            try {
              // Só abre o editor depois da confirmação: se a nuvem recusar, a OS gerada é descartada
              // e o editor recriaria uma OS solta, sem o vínculo com o orçamento.
              await commit((current) => {
                const converted = convertQuote(current, activeQuote.id);
                generated = converted.quotes.find((quote) => quote.id === activeQuote.id)?.orderId ?? "";
                return converted;
              });
            } catch (cause) {
              setError(errorMessage(cause));
              return;
            }
            setNotice("OS gerada e vinculada ao orçamento. Selecione o técnico e ajuste o agendamento antes do atendimento.");
            setError("");
            setDetail(null);
            navigate("orders");
            if (generated) openEditor("order", generated);
          }}
          onOpenOrder={() =>
            setDetail({ kind: "order", id: activeQuote.orderId })
          }
        />
      )}
    </div>
  );
}

function OrderDetail({
  order,
  data,
  error,
  onClose,
  onEdit,
  onActivity,
  onSituation,
  onMore,
}: {
  order: Order;
  data: Database;
  error: string;
  onClose: () => void;
  onEdit: () => void;
  onActivity: (activity: Activity) => void;
  onSituation: (next: OrderSituation) => void;
  onMore: () => void;
}) {
  const [activityKind, setActivityKind] = useState<Activity["kind"] | null>(null);
  const client = data.clients.find((item) => item.id === order.clientId)!;
  const details = getOrderDetails(order);
  const allowed = allowedActivities(details.activities);
  const pending = orderPending(order);
  const equipment = data.equipment.find(
    (item) => item.id === order.equipmentId,
  );
  return (
    <Modal title={order.code} onClose={onClose} wide>
      <div className="modal-body document-body order-detail-screen">
        {error && (
          <div role="alert" className="error-message document-controls">
            {error}
          </div>
        )}
        <div className="document-brand">
          <Brand data={data} compact />
          <span>ORDEM DE SERVIÇO</span>
        </div>
        <div className="detail-heading">
          <h2>{order.title}</h2>
          <Badge value={orderDisplaySituation(order)} />
        </div>
        <div className="detail-grid">
          <div>
            <small>Cliente</small>
            <strong>{client.name}</strong>
            <span>Atendimento: {orderServiceAddress(order, client) || "Endereço não informado"}</span>
            <span>{client.phone}</span>
          </div>
          <div>
            <small>Agendamento</small>
            <strong>
              {displayDate(order.date)} às {order.time}
            </strong>
            <span>
              {orderDurationText(order)} · {order.technician}
            </span>
          </div>
          <div>
            <small>Equipamento</small>
            <strong>{equipment?.name ?? "Não informado"}</strong>
            <span>{equipment?.serial}</span>
            {equipment?.assetCode && equipment.assetCode !== equipment.serial && <span>Código: {equipment.assetCode}</span>}
            {equipment?.model && <span>{equipment.model.brand}{equipment.model.line ? ` · ${equipment.model.line}` : ""} · {equipment.model.name}</span>}
          </div>
          <div>
            <small>Atendimento</small>
            <strong>{order.type}</strong>
            <span>Prioridade {order.priority.toLowerCase()}</span>
          </div>
          <div>
            <small>Responsável pelo atendimento</small>
            <strong>{details.responsibleName || "Não informado"}</strong>
            <span>{details.responsiblePhone || "Telefone não informado"}</span>
          </div>
        </div>
        <EquipmentSelectionSummary value={details.equipmentModels} />
        <h3>Orientações e relato</h3>
        <p className="preserve-lines">
          {order.notes || "Nenhuma observação registrada."}
        </p>
        <div className="document-controls">
          <label className="field">
            Situação
            <select
              value={orderSituation(order)}
              onChange={(event) => onSituation(event.target.value as OrderSituation)}
            >
              {(Object.entries(orderSituationGroups) as [OrderStatus, readonly OrderSituation[]][]).map(([group, situations]) => (
                <optgroup key={group} label={group}>
                  {situations.map((situation) => <option key={situation}>{situation}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          {order.status !== "Finalizada" && allowed.filter((kind) => kind !== "Deslocamento").map((kind) => (
            <button
              key={kind}
              type="button"
              className="button primary"
              disabled={kind === "Check-out" && pending.length > 0}
              title={kind === "Check-out" && pending.length ? `Resolva as pendências antes do check-out: ${pending.map((item) => item.title).join(", ")}` : undefined}
              onClick={() => setActivityKind(kind)}
            >
              {kind === "Pausa" ? <Pause size={17} /> : kind === "Check-out" ? <Check size={17} /> : <Play size={17} />}
              {kind === "Check-in" ? "Check-in · Iniciar tarefa" : kind === "Check-out" ? "Check-out · Finalizar tarefa" : kind}
            </button>
          ))}
        </div>
        {order.status !== "Finalizada" && allowed.includes("Check-out") && pending.length > 0 && (
          <p className="muted document-controls">Pendências antes do check-out: {pending.map((item) => item.title).join(", ")}. Resolva em "Mais informações".</p>
        )}
        <div className="history">
          <h3>Histórico</h3>
          {order.history.length ? (
            [...order.history].reverse().map((item) => (
              <div key={item.id}>
                <span className="history-dot" />
                <span>
                  <strong>{item.description}</strong>
                  <small>{new Date(item.at).toLocaleString("pt-BR")}</small>
                </span>
              </div>
            ))
          ) : (
            <p>Sem eventos registrados.</p>
          )}
        </div>
      </div>
      <OrderPrintable order={order} data={data} details={details} />
      <footer className="modal-footer document-controls">
        <DropdownMenu actions={[
          { label: "Mais informações", icon: FileText, onSelect: onMore },
          { label: "Imprimir", icon: Printer, onSelect: () => window.print() },
        ]} />
        <button className="button primary" onClick={onEdit}>
          <Pencil size={17} />
          Editar OS
        </button>
      </footer>
      {activityKind && (
        <ActivityEditor
          order={order}
          clientAddress={client.address}
          allowed={allowed}
          initialKind={activityKind}
          onClose={() => setActivityKind(null)}
          onSave={(activity) => {
            onActivity(activity);
            setActivityKind(null);
          }}
        />
      )}
    </Modal>
  );
}

function QuoteDetail({
  quote,
  data,
  error,
  isProposal,
  onClose,
  onEdit,
  onStatus,
  onConvertSale,
  onGenerateInvoice,
  onOpenSales,
  onConvert,
  onOpenOrder,
}: {
  quote: Quote;
  data: Database;
  error: string;
  isProposal: boolean;
  onClose: () => void;
  onEdit: () => void;
  onStatus: (next: Quote["status"]) => void;
  onConvertSale: () => void;
  onGenerateInvoice?: (kind: "nfe" | "nfse", id: string) => void;
  onOpenSales: () => void;
  onConvert: () => void;
  onOpenOrder: () => void;
}) {
  const client = data.clients.find((item) => item.id === quote.clientId)!;
  const salesOrder = data.salesOrders.find((item) => item.id === quote.salesOrderId);
  const prefs = data.settings.preferences;
  const print = {
    number: preferenceToggle(prefs, "propostas.impressao.numeroItem"),
    quantity: preferenceToggle(prefs, "propostas.impressao.quantidades"),
    values: preferenceToggle(prefs, "propostas.impressao.valores"),
    totals: preferenceToggle(prefs, "propostas.impressao.totais"),
    signature: preferenceToggle(prefs, "propostas.impressao.assinatura"),
  };
  return (
    <Modal title={quote.code} wide onClose={onClose}>
      <div className="modal-body document-body">
        {error && (
          <div role="alert" className="error-message document-controls">
            {error}
          </div>
        )}
        <div className="document-brand">
          <Brand data={data} compact />
          <span>{isProposal ? "PROPOSTA COMERCIAL" : "ORÇAMENTO"}</span>
        </div>
        <div className="detail-heading">
          <h2>{client.name}</h2>
          <Badge value={quote.status} />
        </div>
        <div className="detail-grid">
          <div>
            <small>Emissão</small>
            <strong>{displayDate(quote.date)}</strong>
          </div>
          <div>
            <small>Validade</small>
            <strong>{displayDate(quote.expires)}</strong>
          </div>
          {quote.assemblyClientId && quote.assemblyClientId !== quote.clientId && <div>
            <small>Local da montagem</small>
            <strong>{data.clients.find((item) => item.id === quote.assemblyClientId)?.name ?? "Cliente não encontrado"}</strong>
          </div>}
        </div>
        <div className="table-scroll">
          <table className="document-table">
            <thead>
              <tr>
                {print.number && <th>Nº</th>}
                <th>Descrição</th>
                {print.quantity && <th>Qtd.</th>}
                {print.values && <th>Unitário</th>}
                {print.values && <th>Total</th>}
              </tr>
            </thead>
            <tbody>
              {quote.items.map((item, index) => (
                <tr key={item.id}>
                  {print.number && <td>{index + 1}</td>}
                  <td>{item.name}</td>
                  {print.quantity && <td>{item.quantity}</td>}
                  {print.values && <td>{currency(item.price)}</td>}
                  {print.values && <td>{currency(Math.round(item.quantity * item.price))}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {print.totals && <div className="document-total">
          <span>
            Subtotal <b>{currency(subtotal(quote.items))}</b>
          </span>
          <span>
            Desconto <b>{currency(quote.discount)}</b>
          </span>
          <strong>
            Total <b>{currency(total(quote))}</b>
          </strong>
        </div>}
        <EquipmentSelectionSummary value={splitAssemblySelections(quote.items, quote.equipmentModels).visible} />
        {quote.approval && (
          <p className="approval-record" role="note">
            Aprovado por {quote.approval.approverName} em{" "}
            {new Date(quote.approval.at).toLocaleString("pt-BR")}
          </p>
        )}
        {quote.status === "Aprovado" && !quote.approval && (
          <p className="approval-record" role="note">
            {isProposal ? "Proposta aprovada" : "Orçamento aprovado"} antes do registro auditável. Os termos permanecem bloqueados.
          </p>
        )}
        {salesOrder && <p className="approval-record" role="note">Pedido de venda vinculado: <strong>{salesOrder.code}</strong></p>}
        <h3>Condições e observações</h3>
        <p className="preserve-lines">{quote.notes || "Não informadas."}</p>
        {print.signature && <section className="print-signature-line">
          <p>Data da aprovação: ____/____/________</p>
          <p>{"_".repeat(48)}</p>
          <p>Assinatura do cliente</p>
        </section>}
        {!quote.orderId && (
          <div className="document-controls">
            <label className="field">
              Situação
              <select
                value={quote.status}
                disabled={quote.status === "Aprovado"}
                onChange={(event) =>
                  onStatus(event.target.value as Quote["status"])
                }
              >
                {["Rascunho", "Enviado", "Aprovado", "Recusado"].map(
                  (status) => (
                    <option key={status}>{status}</option>
                  ),
                )}
              </select>
            </label>
          </div>
        )}
      </div>
      <footer className="modal-footer document-controls">
        <DropdownMenu actions={[
          { label: "Imprimir", icon: Printer, onSelect: () => window.print() },
          { label: "Enviar por e-mail", icon: Mail, disabled: !client.email, hint: client.email ? undefined : "cliente sem e-mail",
            onSelect: () => { location.href = documentMailto(data, { kind: "propostas", client, code: quote.code, date: quote.date, amount: total(quote) }); } },
          ...(onGenerateInvoice ? quoteInvoiceActions(data, quote, onGenerateInvoice) : []).map((action, index) => ({ ...action, separatorBefore: index === 0 })),
        ]} />
        {!quote.orderId && quote.status !== "Aprovado" && (
          <button className="button secondary" onClick={onEdit}>
            <Pencil size={17} />
            Editar
          </button>
        )}
        {quote.status === "Aprovado" && (salesOrder
          ? <button className="button secondary" onClick={onOpenSales}>
            <ClipboardCheck size={17} />Ver pedidos de venda
          </button>
          : <button className="button secondary" onClick={onConvertSale}>
            <Plus size={17} />Gerar pedido de venda
          </button>)}
        {quote.orderId ? (
          <button className="button primary" onClick={onOpenOrder}>
            <FileText size={17} />
            Abrir OS
          </button>
        ) : (
          quote.status === "Aprovado" && (
            <button className="button primary" onClick={onConvert}>
              <Plus size={17} />
              Gerar OS
            </button>
          )
        )}
      </footer>
    </Modal>
  );
}

function SettingsPanel({
  data,
  commit,
  onSuccess,
  onError,
  cloud = false,
  role = null,
  initialCategory,
  onOpenFiscal,
}: {
  data: Database;
  commit: (update: Database | ((data: Database) => Database)) => void;
  onSuccess: (text: string) => void;
  onError: (text: string) => void;
  cloud?: boolean;
  role?: CompanyRole | null;
  initialCategory?: string;
  onOpenFiscal: () => void;
}) {
  const [category, setCategory] = useState(
    ["empresa", "acesso", "atendimento", "relatorios", "fiscal", "dados"].includes(initialCategory ?? "") ? initialCategory! : "empresa");
  const [logo, setLogo] = useState(data.settings.logo);
  const [logoLoading, setLogoLoading] = useState(false);
  const [companyCnpj, setCompanyCnpj] = useState(data.settings.cnpj);
  const [companyLookup, setCompanyLookup] = useState<CompanyRegistration | null>(null);
  const [companyLookupBusy, setCompanyLookupBusy] = useState(false);
  const [companyLookupError, setCompanyLookupError] = useState("");
  const categories = [
    ["empresa", "Empresa"],
    ["acesso", "Usuários e acesso"],
    ["atendimento", "Atendimento e deslocamento"],
    ["relatorios", "Relatórios"],
    ["fiscal", "Fiscal e certificado"],
    ["dados", "Dados e backup"],
  ];
  async function importBackup(file?: File) {
    if (!file) return;
    try {
      if (file.size > 5_000_000) throw new Error("O backup deve ter até 5 MB.");
      const restored = validateDatabase(JSON.parse(await file.text()));
      if (
        !confirm(
          `Substituir a base local por este backup? ${restored.clients.length} clientes, ${restored.orders.length} OS. Esta operação substitui os dados atuais.`,
        )
      )
        return;
      commit(restored);
      setLogo(restored.settings.logo);
      onSuccess("Backup restaurado.");
      onError("");
    } catch (cause) {
      onError(errorMessage(cause));
    }
  }
  return (
    <div className="settings-page">
      <nav className="settings-categories" aria-label="Categorias de configurações">
        <DropdownMenu label={categories.find(([id]) => id === category)![1]}
          accessibleLabel="Selecionar categoria de configurações"
          actions={categories.map(([id, label]) => ({
            label, current: category === id, onSelect: () => setCategory(id),
          }))} />
      </nav>
      {category === "acesso" && <section className="settings-section">
        <div className="section-heading"><h2>Usuários e acesso</h2></div>
        {cloud && role === "owner" && <UserSettings clients={data.clients} />}
        {cloud && <PasswordSettings />}
        {!cloud && <p>Gerenciamento de usuários e senhas fica disponível quando a autenticação em nuvem está configurada.</p>}
      </section>}
      {category === "atendimento" && <TravelSettings key={JSON.stringify([data.settings.fuelPrice, data.settings.kilometersPerLiter, data.settings.kilometerRate, data.settings.assistancePoint, data.settings.assistanceAddress])} data={data} commit={commit} onSuccess={onSuccess} onError={onError} />}
      {category === "relatorios" && <ReportSettingsPanel key={JSON.stringify(data.settings.reportSettings)} data={data} commit={commit} onSuccess={onSuccess} onError={onError} />}
      {category === "fiscal" && <section className="settings-section">
        <div className="section-heading"><h2>Fiscal e certificado digital</h2></div>
        <p>Configure os dados fiscais da empresa, o certificado A1, referências, matrizes tributárias e numeração na área Fiscal.</p>
        <p>O certificado é enviado somente ao backend fiscal seguro e armazenado criptografado. Não selecione nem envie o A1 enquanto o backend não estiver conectado.</p>
        <button type="button" className="button primary" onClick={onOpenFiscal}>Abrir configurações fiscais</button>
      </section>}
      {category === "empresa" && <section className="settings-section">
        <div className="section-heading">
          <h2>Identidade da empresa</h2>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const cnpj = normalizeCnpj(companyCnpj);
            if (!isValidCnpj(cnpj)) {
              setCompanyLookup(null);
              setCompanyLookupError("Informe um CNPJ válido para consultar.");
              return;
            }
            setCompanyLookupBusy(true);
            setCompanyLookup(null);
            setCompanyLookupError("");
            void lookupCompanyByCnpj(cnpj, AbortSignal.timeout(15000))
              .then(setCompanyLookup)
              .catch((cause: unknown) => setCompanyLookupError(errorMessage(cause)))
              .finally(() => setCompanyLookupBusy(false));
          }}
        >
          <h3>Consultar cadastro pelo CNPJ</h3>
          <p>A consulta envia o CNPJ digitado às fontes públicas <a href="https://docs.cnpj.ws/referencia-de-api/api-publica/consultando-cnpj" target="_blank" rel="noreferrer">CNPJ.ws</a> e, se necessário, <a href="https://brasilapi.com.br/docs" target="_blank" rel="noreferrer">BrasilAPI</a>. Confira os dados retornados; a pesquisa não salva alterações automaticamente.</p>
          <div className="form-grid">
            <label className="field">CNPJ da empresa
              <input
                inputMode="numeric"
                autoComplete="off"
                value={companyCnpj}
                onChange={(event) => {
                  setCompanyCnpj(normalizeCnpj(event.target.value).slice(0, 14));
                  setCompanyLookup(null);
                  setCompanyLookupError("");
                }}
                placeholder="00.000.000/0000-00"
                maxLength={14}
                required
              />
            </label>
          </div>
          {companyLookupBusy && <p role="status">Consultando cadastro público do CNPJ…</p>}
          {companyLookupError && <p role="alert" className="error-message">{companyLookupError}</p>}
          {companyLookup && normalizeCnpj(companyLookup.cnpj) === normalizeCnpj(companyCnpj) && (
            <div className="cnpj-result">
              <strong>{companyLookup.tradeName || companyLookup.legalName}</strong>
              <span>{companyLookup.legalName}</span>
              <span>{formatCnpj(companyLookup.cnpj)} · {companyLookup.registrationStatus || "Situação não informada"}</span>
              {companyLookup.address && <span>{companyLookup.address}</span>}
              {companyLookup.phone && <span>Telefone(s): {companyLookup.phone}</span>}
              {companyLookup.email && <span>E-mail: {companyLookup.email}</span>}
              {companyLookup.stateRegistrations?.length ? <span>Inscrições estaduais: {companyLookup.stateRegistrations.map((item) =>
                `${item.state}: ${item.number} (${item.active === null ? "situação não informada" : item.active ? "ativa" : "inativa"})`).join(" · ")}</span> :
                <span>A fonte consultada não retornou inscrição estadual; confirme com a SEFAZ/contabilidade.</span>}
              {companyLookup.mainCnae && <span>CNAE principal: {companyLookup.mainCnae}{companyLookup.mainCnaeDescription ? ` - ${companyLookup.mainCnaeDescription}` : ""}</span>}
              {companyLookup.secondaryCnaes?.length ? <span>CNAEs secundários: {companyLookup.secondaryCnaes.join(" · ")}</span> : null}
              {companyLookup.legalNature && <span>Natureza jurídica: {companyLookup.legalNature}</span>}
              {companyLookup.companySize && <span>Porte: {companyLookup.companySize}</span>}
              <span>Simples Nacional: {companyLookup.simpleNationalOptIn === null || companyLookup.simpleNationalOptIn === undefined ? "não informado" : companyLookup.simpleNationalOptIn ? "optante" : "não optante"}</span>
              <span>MEI: {companyLookup.meiOptIn === null || companyLookup.meiOptIn === undefined ? "não informado" : companyLookup.meiOptIn ? "optante" : "não optante"}</span>
              <small>A consulta pública não comprova a situação fiscal e pode omitir IE/telefones/e-mails. Inscrição municipal e regime tributário precisam ser confirmados separadamente. Este cadastro não atualiza o emitente em Financeiro &gt; Fiscal; revise também os dados fiscais e o A1 nessa área antes de emitir.</small>
              <button
                type="button"
                className="button secondary"
                disabled={companyLookupBusy}
                onClick={() => {
                  try {
                    const replacingCompany = data.settings.cnpj &&
                      normalizeCnpj(data.settings.cnpj) !== normalizeCnpj(companyLookup.cnpj);
                    if (replacingCompany && !window.confirm("O CNPJ consultado é diferente do cadastro atual. Substituir os dados cadastrais salvos da empresa?"))
                      return;
                    commit((current) => ({
                      ...current,
                      settings: {
                        ...current.settings,
                        cnpj: companyLookup.cnpj,
                        legalName: companyLookup.legalName || (replacingCompany ? "" : current.settings.legalName),
                        tradeName: companyLookup.tradeName || (replacingCompany ? "" : current.settings.tradeName),
                        registrationStatus: companyLookup.registrationStatus || (replacingCompany ? "" : current.settings.registrationStatus),
                        openingDate: companyLookup.openingDate || (replacingCompany ? "" : current.settings.openingDate),
                        address: companyLookup.address || (replacingCompany ? "" : current.settings.address),
                        addressDetails: companyLookup.addressDetails ?? (replacingCompany
                          ? { street: "", number: "", complement: "", district: "", postalCode: "", municipality: "", city: "", state: "" }
                          : current.settings.addressDetails),
                        phone: companyLookup.phone || (replacingCompany ? "" : current.settings.phone),
                        email: companyLookup.email || (replacingCompany ? "" : current.settings.email),
                        stateRegistrations: companyLookup.stateRegistrations?.length
                          ? companyLookup.stateRegistrations : replacingCompany ? [] : current.settings.stateRegistrations,
                        mainCnae: companyLookup.mainCnae || (replacingCompany ? "" : current.settings.mainCnae),
                        mainCnaeDescription: companyLookup.mainCnaeDescription || (replacingCompany ? "" : current.settings.mainCnaeDescription),
                        secondaryCnaes: companyLookup.secondaryCnaes?.length
                          ? companyLookup.secondaryCnaes : replacingCompany ? [] : current.settings.secondaryCnaes,
                        legalNature: companyLookup.legalNature || (replacingCompany ? "" : current.settings.legalNature),
                        companySize: companyLookup.companySize || (replacingCompany ? "" : current.settings.companySize),
                        simpleNationalOptIn: companyLookup.simpleNationalOptIn ?? (replacingCompany ? null : current.settings.simpleNationalOptIn),
                        meiOptIn: companyLookup.meiOptIn ?? (replacingCompany ? null : current.settings.meiOptIn),
                        registrationData: companyLookup.raw,
                      },
                    }));
                    setCompanyCnpj(companyLookup.cnpj);
                    onSuccess("Dados cadastrais atualizados. Confira e complete as informações fiscais antes de emitir.");
                    onError("");
                  } catch (cause) {
                    onError(errorMessage(cause));
                  }
                }}
              >
                Aplicar dados ao cadastro da empresa
              </button>
            </div>
          )}
          <button className="button secondary" type="submit" disabled={companyLookupBusy || !isValidCnpj(companyCnpj)}>
            {companyLookupBusy ? "Consultando…" : "Consultar CNPJ"}
          </button>
        </form>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            try {
              commit((current) => ({
                ...current,
                settings: {
                  ...current.settings,
                  company: String(form.get("company")).trim(),
                  technician: String(form.get("technician")).trim(),
                  phone: String(form.get("phone") ?? "").trim(),
                  email: String(form.get("email") ?? "").trim(),
                  logo,
                },
              }));
              onSuccess("Configurações salvas.");
              onError("");
            } catch (cause) {
              onError(errorMessage(cause));
            }
          }}
        >
          <div className="brand-settings">
            <div className="logo-preview">
              {logo ? (
                <img src={logo} alt="Logo da empresa" />
              ) : (
                <Brand data={data} />
              )}
            </div>
            <div className="logo-actions">
              <label className="button secondary">
                <Upload size={17} />
                Carregar logo
                <input
                  aria-label="Carregar logo da empresa"
                  className="file-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    setLogoLoading(true);
                    try {
                      setLogo(await prepareLogo(file));
                      onError("");
                    } catch (cause) {
                      onError(errorMessage(cause));
                    } finally {
                      setLogoLoading(false);
                    }
                  }}
                />
              </label>
              {logo && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setLogo("")}
                >
                  Remover imagem
                </button>
              )}
            </div>
          </div>
          <div className="form-grid">
            <label className="field">
              Nome da empresa *
              <input
                name="company"
                defaultValue={data.settings.company}
                key={data.settings.company}
                required
                maxLength={100}
                readOnly={cloud}
              />
              {cloud && (
                <small>Nome definido ao provisionar a empresa; edição remota ainda não está habilitada.</small>
              )}
            </label>
            <label className="field">
              Técnico padrão *
              <input
                name="technician"
                defaultValue={data.settings.technician}
                key={data.settings.technician}
                required
                maxLength={100}
              />
            </label>
            <label className="field">
              Telefone / WhatsApp
              <input
                name="phone"
                type="tel"
                defaultValue={data.settings.phone}
                key={`phone-${data.settings.phone}`}
                maxLength={100}
                placeholder="(47) 99999-9999"
              />
              <small>Aparece nas etiquetas QR e no portal do cliente.</small>
            </label>
            <label className="field">
              E-mail
              <input
                name="email"
                type="email"
                defaultValue={data.settings.email}
                key={`email-${data.settings.email}`}
                maxLength={320}
                placeholder="contato@empresa.com.br"
              />
            </label>
            {[
              ["CNPJ", data.settings.cnpj],
              ["Razão social", data.settings.legalName],
              ["Nome fantasia", data.settings.tradeName],
              ["Situação cadastral", data.settings.registrationStatus],
              ["Data de abertura", data.settings.openingDate],
              ["Endereço cadastral", data.settings.address],
              ["CNAE principal", data.settings.mainCnae ? `${data.settings.mainCnae} ${data.settings.mainCnaeDescription}` : ""],
              ["CNAEs secundários", data.settings.secondaryCnaes.join(" · ")],
              ["Natureza jurídica", data.settings.legalNature],
              ["Porte", data.settings.companySize],
              ["Simples Nacional", data.settings.simpleNationalOptIn === null ? "" : data.settings.simpleNationalOptIn ? "Optante" : "Não optante"],
              ["MEI", data.settings.meiOptIn === null ? "" : data.settings.meiOptIn ? "Optante" : "Não optante"],
            ]
              .filter(([, value]) => value)
              .map(([label, value]) => (
                <label className="field" key={label}>
                  {label}
                  <input value={value} readOnly />
                </label>
              ))}
            {data.settings.stateRegistrations.map((registration, index) => (
              <label className="field" key={`${registration.state}-${registration.number}-${index}`}>
                Inscrição estadual ({registration.state}, {registration.active ? "ativa" : "inativa"})
                <input value={registration.number} readOnly />
              </label>
            ))}
          </div>
          <button
            disabled={logoLoading}
            className="button primary"
            type="submit"
          >
            <Check size={17} />
            Salvar configurações
          </button>
        </form>
      </section>}
      {category === "dados" && <><section className="settings-section">
        <div className="section-heading">
          <h2>{cloud ? "Exportação da base" : "Backup e restauração"}</h2>
          <span className="tag">
            {cloud ? "Dados compartilhados na nuvem" : "Armazenamento local"}
          </span>
        </div>
        <div className="backup-summary">
          <div>
            <strong>{data.clients.length}</strong>
            <small>Clientes</small>
          </div>
          <div>
            <strong>{data.orders.length}</strong>
            <small>Ordens de serviço</small>
          </div>
          <div>
            <strong>{data.products.length}</strong>
            <small>Produtos</small>
          </div>
          <div>
            <strong>{data.quotes.length}</strong>
            <small>Orçamentos</small>
          </div>
          <div>
            <strong>{data.expenses.length}</strong>
            <small>Despesas</small>
          </div>
        </div>
        <div className="settings-actions">
          <button
            className="button secondary"
            onClick={() =>
              downloadFile(
                `alpha-tec-backup-${localDay()}.json`,
                JSON.stringify(data, null, 2),
              )
            }
          >
            <ArrowDownToLine size={17} />
            {cloud ? "Exportar dados" : "Exportar backup"}
          </button>
          {!cloud && (
            <label className="button secondary">
              <Upload size={17} />
              Restaurar backup
              <input
                aria-label="Restaurar backup"
                className="file-input"
                type="file"
                accept=".json,application/json"
                onChange={(event) => {
                  void importBackup(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
            </label>
          )}
        </div>
      </section>
      {!cloud && <section className="settings-section">
        <div className="section-heading">
          <h2>Base de dados</h2>
        </div>
        <div className="settings-actions">
          <button
            className="button secondary"
            onClick={() => {
              if (
                !confirm(
                  "Apagar TODOS os dados locais e iniciar uma base vazia? Exporte um backup antes.",
                )
              )
                return;
              try {
                commit({
                  version: 1,
                  finance: { accounts: [], entries: [], invoices: [] },
                  clients: [],
                  equipment: [],
                  equipmentBrands: [],
                  equipmentModels: [],
                  supplierEquipment: [],
                  maintenanceContracts: [],
                  maintenanceEquipmentTypes: [],
                  products: [],
                  services: [],
                  orders: [],
                  quotes: [],
                  salesOrders: [],
                  outgoingInvoices: [],
                  serviceInvoices: [],
                  contractCharges: [],
                  movements: [],
                  expenses: [],
                  questionnaires: [],
                  orderTypeQuestionnaires: [],
                  settings: data.settings,
                });
                onSuccess("Base vazia criada.");
                onError("");
              } catch (cause) {
                onError(errorMessage(cause));
              }
            }}
          >
            Iniciar base vazia
          </button>
          <button
            className="button secondary danger"
            onClick={() => {
              if (
                !confirm(
                  "Substituir TODOS os dados locais pelos exemplos de demonstração? Exporte um backup antes.",
                )
              )
                return;
              try {
                const demo = demoDatabase();
                commit({ ...demo, settings: data.settings });
                onSuccess("Demonstração restaurada.");
                onError("");
              } catch (cause) {
                onError(errorMessage(cause));
              }
            }}
          >
            Restaurar demonstração
          </button>
        </div>
      </section>}</>}
    </div>
  );
}
