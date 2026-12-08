import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, Navigate, useLocation } from 'react-router-dom';
import { Bell, Menu, PawPrint, X, Siren } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { supabase, configured } from '../lib/supabase';

const links = [
  ['/pets', 'Find a Pet'], ['/report/lost', 'Report Lost'], ['/report/found', 'Report Found'],
  ['/match', 'AI Match'], ['/rescue', 'Rescue Network'], ['/stories', 'Success Stories'], ['/care', 'Pet Care'],
];

export function Navbar() {
  const { user, isAdmin, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);

  useEffect(() => {
    if (!user) return setUnread(0);
    const load = () => supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('read', false).then(({ count }) => setUnread(count || 0));
    load();
    const ch = supabase.channel('notif-' + user.id)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` }, load).subscribe();
    return () => supabase.removeChannel(ch);
  }, [user]);

  const cls = ({ isActive }) => `rounded-full px-3 py-2 text-sm font-bold transition hover:text-nova ${isActive ? 'text-nova' : ''}`;
  return (
    <header className="sticky top-0 z-40 border-b border-cocoa/10 bg-cream/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
        <Link to="/" className="flex items-center gap-2 font-display text-2xl font-extrabold">
          <span className="grid h-10 w-10 place-items-center rounded-2xl bg-nova text-white"><PawPrint className="h-6 w-6" /></span>PetNova
        </Link>
        <nav className="hidden items-center lg:flex">{links.map(([to, t]) => <NavLink key={to} to={to} className={cls}>{t}</NavLink>)}</nav>
        <div className="hidden items-center gap-2 lg:flex">
          <Link to="/emergency" className="btn !bg-red-600 !px-4 !py-2 text-white"><Siren className="h-4 w-4" />Emergency</Link>
          {user ? (
            <>
              <Link to="/dashboard?tab=notifications" className="relative p-2" aria-label="Notifications">
                <Bell />{unread > 0 && <span className="absolute right-0 top-0 grid h-5 w-5 place-items-center rounded-full bg-nova text-xs text-white">{unread}</span>}
              </Link>
              {isAdmin && <Link to="/admin" className="btn-ghost !px-4 !py-2">Admin</Link>}
              <Link to="/dashboard" className="btn-ghost !px-4 !py-2">Dashboard</Link>
              <button onClick={signOut} className="text-sm font-bold text-cocoa-soft hover:text-nova">Sign out</button>
            </>
          ) : <Link to="/login" className="btn-primary !px-5 !py-2">Sign in</Link>}
        </div>
        <button className="lg:hidden" onClick={() => setOpen(!open)} aria-label="Menu">{open ? <X /> : <Menu />}</button>
      </div>
      {open && (
        <div className="space-y-1 border-t border-cocoa/10 bg-cream px-4 py-3 lg:hidden">
          {links.map(([to, t]) => <NavLink key={to} to={to} className={cls}>{t}</NavLink>)}
          <NavLink to="/emergency" className={cls}>🚨 Emergency</NavLink>
          {user ? <><NavLink to="/dashboard" className={cls}>Dashboard</NavLink>{isAdmin && <NavLink to="/admin" className={cls}>Admin</NavLink>}<button onClick={signOut} className="block px-3 py-2 text-sm font-bold">Sign out</button></>
            : <NavLink to="/login" className={cls}>Sign in</NavLink>}
        </div>
      )}
    </header>
  );
}

export function Footer() {
  return (
    <footer className="mt-16 bg-cocoa text-cream">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 md:grid-cols-4">
        <div className="md:col-span-2">
          <p className="font-display text-2xl font-extrabold">PetNova</p>
          <p className="mt-2 text-cream/70">Every Paw Deserves to Find Its Way Home.</p>
          <p className="mt-4 text-sm text-cream/50">Built in Bengaluru for pet families across India.</p>
        </div>
        <div className="space-y-2 text-sm">
          <p className="font-bold text-nova-gold">Platform</p>
          {[['/pets', 'Find a Pet'], ['/match', 'AI Matching'], ['/rescue', 'Rescue Network'], ['/stories', 'Success Stories']].map(([to, t]) => <Link key={to} to={to} className="block hover:text-nova-gold">{t}</Link>)}
        </div>
        <div className="space-y-2 text-sm">
          <p className="font-bold text-nova-gold">Help</p>
          {[['/care', 'Pet Care & Safety'], ['/emergency', 'Emergency Rescue'], ['/dashboard?tab=qr', 'QR Pet Tags']].map(([to, t]) => <Link key={to} to={to} className="block hover:text-nova-gold">{t}</Link>)}
        </div>
      </div>
      <p className="border-t border-cream/10 py-4 text-center text-xs text-cream/50">© {new Date().getFullYear()} PetNova. AI matches are suggestions, not confirmed identities.</p>
    </footer>
  );
}

export function Layout() {
  return (
    <div className="flex min-h-screen flex-col">
      {!configured && (
        <div className="bg-amber-200 px-4 py-2 text-center text-sm font-bold">
          Supabase is not configured. Copy .env.example to .env and add your project URL and anon key.
        </div>
      )}
      <Navbar />
      <main className="flex-1"><Outlet /></main>
      <Footer />
    </div>
  );
}

export function Protected({ children, admin }) {
  const { user, isAdmin, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="py-24 text-center">Loading…</div>;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname + loc.search }} replace />;
  if (admin && !isAdmin) return <Navigate to="/" replace />;
  return children;
}
