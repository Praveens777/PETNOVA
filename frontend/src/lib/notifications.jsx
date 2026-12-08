import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { supabase } from './supabase';
import { useAuth } from './auth';
import { useToast } from '../components/Toast';

const Ctx = createContext({ unread: 0, refresh: () => {} });
export const useNotifications = () => useContext(Ctx);

/** One live subscription: keeps the unread badge fresh, shows a toast, and a system notification when the tab is hidden. */
export function NotificationsProvider({ children }) {
  const { user } = useAuth();
  const toast = useToast();
  const [unread, setUnread] = useState(0);

  const refresh = useCallback(() => {
    if (!user) return setUnread(0);
    supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('read', false)
      .then(({ count }) => setUnread(count || 0));
  }, [user]);

  useEffect(() => {
    refresh();
    if (!user) return undefined;
    const ch = supabase.channel(`notif-${user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` }, async ({ new: n }) => {
        refresh();
        toast(n.title, { to: n.link || '/dashboard?tab=notifications' });
        if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
          const reg = await navigator.serviceWorker?.getRegistration();
          // Same tag as the server push, so a phone never shows the same alert twice.
          reg?.showNotification(n.title, { body: n.body || '', tag: n.id, icon: '/icons/icon-192.png', data: { url: n.link || '/' } });
        }
      }).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [user, refresh, toast]);

  return <Ctx.Provider value={{ unread, refresh }}>{children}</Ctx.Provider>;
}
