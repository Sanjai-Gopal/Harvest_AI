import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { errorMessage } from "../lib/api";
import { formatDateTime } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { getUnreadNotificationCount, listNotifications, markAllNotificationsRead, markNotificationRead, type AppNotification } from "../lib/notifications";
import { EmptyState, ErrorBanner, Spinner } from "./ui";

export default function NotificationBell() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const container = useRef<HTMLDivElement>(null);

  const refreshCount = useCallback(async () => {
    try {
      const result = await getUnreadNotificationCount();
      setUnread(result.unread);
    } catch {
      // The dropdown surfaces request failures; background polling stays quiet.
    }
  }, []);

  useEffect(() => {
    void refreshCount();
    const timer = window.setInterval(() => void refreshCount(), 30000);
    return () => window.clearInterval(timer);
  }, [refreshCount]);

  useEffect(() => {
    function close(event: MouseEvent) {
      if (open && container.current && !container.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const result = await listNotifications({ page_size: 6 });
      setItems(result.items);
      await refreshCount();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next) await load();
  }

  async function openNotification(notification: AppNotification) {
    if (!notification.is_read) {
      try {
        await markNotificationRead(notification.id);
        setUnread((value) => Math.max(0, value - 1));
      } catch (err) {
        setError(errorMessage(err));
        return;
      }
    }
    setOpen(false);
    navigate(notification.link || "/notifications");
  }

  async function readAll() {
    setError("");
    try {
      await markAllNotificationsRead();
      setUnread(0);
      setItems((current) => current.map((item) => ({ ...item, is_read: true })));
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="relative" ref={container}>
      <button id="notification-bell" type="button" className="relative flex h-9 w-9 items-center justify-center rounded-full border border-stone-200 bg-white text-forest-900 shadow-xs transition hover:border-forest-300 hover:bg-forest-50" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`} aria-expanded={open} onClick={() => void toggle()}>
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></svg>
        {unread > 0 && <span data-testid="notification-unread" className="absolute -right-1.5 -top-1.5 flex min-h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-[min(24rem,calc(100vw-2rem))] rounded-2xl border border-stone-200 bg-white p-3 shadow-xl" role="dialog" aria-label={t("Recent notifications")}>
          <div className="flex items-center justify-between gap-2 px-1"><h2 className="font-display text-lg text-forest-950">{t("Notifications")}</h2>{unread > 0 && <button type="button" className="text-xs font-semibold text-forest-700 underline" onClick={() => void readAll()}>{t("Mark all read")}</button>}</div>
          {loading ? <Spinner label={t("Loading notifications…")} /> : error ? <div className="mt-2"><ErrorBanner message={error} onRetry={() => void load()} /></div> : items.length === 0 ? <div className="mt-2"><EmptyState title={t("No notifications yet")} hint={t("Booking, request and order updates will appear here.")} /></div> : (
            <ul className="mt-2 divide-y divide-stone-100">{items.map((item) => (
              <li key={item.id}><button type="button" data-testid="notification-item" className={`w-full rounded-xl px-3 py-3 text-left hover:bg-forest-50 ${item.is_read ? "opacity-70" : "bg-forest-50/60"}`} onClick={() => void openNotification(item)}><span className="flex items-center gap-2"><span className="text-sm font-semibold text-forest-950">{item.title}</span>{!item.is_read && <span className="h-2 w-2 rounded-full bg-forest-600" aria-label={t("Unread")} />}</span><span className="mt-1 block text-xs leading-relaxed text-stone-600">{item.message}</span><span className="mt-1 block text-[11px] text-stone-400">{formatDateTime(item.created_at)}</span></button></li>
            ))}</ul>
          )}
          <Link to="/notifications" className="mt-2 block rounded-xl border-t border-stone-100 px-3 pt-3 text-center text-xs font-semibold text-forest-700" onClick={() => setOpen(false)}>{t("View all notifications")}</Link>
        </div>
      )}
    </div>
  );
}
