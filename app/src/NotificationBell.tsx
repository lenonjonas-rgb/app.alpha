import { useId, useRef } from "react";
import { Bell, CalendarClock, CheckCheck, Headset, Mail, MailOpen, Trash2 } from "lucide-react";
import type { AppNotification, NotificationStates } from "./notifications";

export function NotificationBell({ notifications, states, error, onDismissError, onOpen, onMarkRead, onMarkUnread, onDismiss }: {
  /** Já sem as excluídas. */
  notifications: AppNotification[];
  states: NotificationStates;
  error: string;
  onDismissError: () => void;
  onOpen: (notification: AppNotification) => void;
  onMarkRead: (keys: string[]) => void;
  onMarkUnread: (keys: string[]) => void;
  onDismiss: (keys: string[]) => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const unread = notifications.filter((item) => !states[item.key]?.readAt);
  const read = notifications.filter((item) => states[item.key]?.readAt);
  const label = unread.length ? `Notificações: ${unread.length} não lida(s)` : "Notificações";

  return <div className="notification-bell">
    <button ref={trigger} type="button" className="icon-button topbar-gear" popoverTarget={id}
      aria-haspopup="dialog" aria-expanded="false" title={label} aria-label={label}>
      <Bell size={19} />
      {unread.length > 0 && <span className="notification-count" aria-hidden="true">{unread.length > 99 ? "99+" : unread.length}</span>}
    </button>
    <div ref={popup} id={id} popover="auto" role="dialog" aria-label="Notificações" className="notification-popup"
      onToggle={(event) => {
        const open = event.newState === "open";
        trigger.current?.setAttribute("aria-expanded", String(open));
        if (!open || !trigger.current || !popup.current) return;
        const anchor = trigger.current.getBoundingClientRect();
        const width = popup.current.getBoundingClientRect().width;
        popup.current.style.left = `${Math.max(8, Math.min(anchor.right - width, window.innerWidth - width - 8))}px`;
        popup.current.style.top = `${anchor.bottom + 8}px`;
        popup.current.style.maxHeight = `${Math.max(200, window.innerHeight - anchor.bottom - 24)}px`;
      }}>
      <div className="notification-head">
        <strong>Notificações</strong>
        <div>
          <button type="button" className="text-button" disabled={!unread.length}
            onClick={() => onMarkRead(unread.map((item) => item.key))}><CheckCheck size={15} />Marcar todas como lidas</button>
          <button type="button" className="text-button" disabled={!read.length}
            onClick={() => onDismiss(read.map((item) => item.key))}><Trash2 size={15} />Excluir lidas</button>
        </div>
      </div>
      {error && <p role="alert" className="notification-error">{error}
        <button type="button" className="text-button" onClick={onDismissError}>Fechar</button></p>}
      {!notifications.length && <p className="notification-empty">Nenhuma notificação.</p>}
      <ul className="notification-list">{notifications.map((item) => {
        const isRead = !!states[item.key]?.readAt;
        const Icon = item.kind === "request" ? Headset : CalendarClock;
        return <li key={item.key} className={`notification-item${isRead ? "" : " unread"}${item.urgent ? " urgent" : ""}`}>
          <button type="button" className="notification-open" onClick={() => {
            popup.current?.hidePopover();
            onMarkRead([item.key]);
            onOpen(item);
          }}>
            <Icon size={18} />
            <span><strong>{item.title}</strong><small>{item.detail}</small></span>
          </button>
          <div className="notification-actions">
            {isRead
              ? <button type="button" className="icon-button" title="Marcar como não lida" aria-label={`Marcar como não lida: ${item.title}`}
                onClick={() => onMarkUnread([item.key])}><Mail size={16} /></button>
              : <button type="button" className="icon-button" title="Marcar como lida" aria-label={`Marcar como lida: ${item.title}`}
                onClick={() => onMarkRead([item.key])}><MailOpen size={16} /></button>}
            <button type="button" className="icon-button" title="Excluir notificação" aria-label={`Excluir notificação: ${item.title}`}
              onClick={() => onDismiss([item.key])}><Trash2 size={16} /></button>
          </div>
        </li>;
      })}</ul>
    </div>
  </div>;
}
