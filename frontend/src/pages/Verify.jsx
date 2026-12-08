import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';

/** Shown if a session exists but the e-mail is not confirmed yet (e.g. confirmation was switched on later). */
export default function Verify() {
  const { user, signOut, loading } = useAuth();
  const [msg, setMsg] = useState('');
  if (loading) return <div className="py-24 text-center">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.email_confirmed_at) return <Navigate to="/dashboard" replace />;
  const resend = async () => {
    const { error } = await supabase.auth.resend({ type: 'signup', email: user.email, options: { emailRedirectTo: `${window.location.origin}/login` } });
    setMsg(error ? error.message : 'Verification e-mail sent. Check your inbox and spam folder.');
  };
  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <div className="card space-y-4 text-center">
        <p className="text-5xl">🔒</p>
        <h1 className="text-3xl font-extrabold">Please verify your email</h1>
        <p className="text-cocoa-soft">Your account <b>{user.email}</b> is not verified yet. Verified accounts keep PetNova safe for every pet family.</p>
        {msg && <p className="rounded-2xl bg-sand p-3 text-sm">{msg}</p>}
        <button onClick={resend} className="btn-primary w-full">Resend verification e-mail</button>
        <button onClick={signOut} className="btn-ghost w-full">Sign out</button>
      </div>
    </div>
  );
}
