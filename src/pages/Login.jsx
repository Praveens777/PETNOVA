import { useState } from 'react';
import { useNavigate, useLocation, Navigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { Field } from '../components/Common';

export default function Login() {
  const { user } = useAuth();
  const nav = useNavigate();
  const from = useLocation().state?.from || '/dashboard';
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ email: '', password: '', full_name: '', phone: '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  if (user) return <Navigate to={from} replace />;

  async function submit(e) {
    e.preventDefault(); setBusy(true); setMsg('');
    const res = mode === 'login'
      ? await supabase.auth.signInWithPassword({ email: f.email, password: f.password })
      : await supabase.auth.signUp({ email: f.email, password: f.password, options: { data: { full_name: f.full_name, phone: f.phone } } });
    setBusy(false);
    if (res.error) return setMsg(res.error.message);
    if (mode === 'signup' && !res.data.session) return setMsg('Check your email to confirm your account, then sign in.');
    nav(from);
  }

  async function reset() {
    if (!f.email) return setMsg('Enter your email first.');
    const { error } = await supabase.auth.resetPasswordForEmail(f.email, { redirectTo: window.location.origin });
    setMsg(error ? error.message : 'Password reset email sent.');
  }

  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <form onSubmit={submit} className="card space-y-4">
        <h1 className="text-3xl font-extrabold">{mode === 'login' ? 'Welcome back' : 'Join PetNova'}</h1>
        {mode === 'signup' && <>
          <Field label="Full name"><input className="input" required value={f.full_name} onChange={set('full_name')} /></Field>
          <Field label="Phone" hint="Never shown publicly."><input className="input" value={f.phone} onChange={set('phone')} /></Field>
        </>}
        <Field label="Email"><input type="email" className="input" required value={f.email} onChange={set('email')} /></Field>
        <Field label="Password"><input type="password" minLength={6} className="input" required value={f.password} onChange={set('password')} /></Field>
        {msg && <p className="rounded-2xl bg-sand p-3 text-sm">{msg}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button>
        <div className="flex justify-between text-sm font-bold text-nova">
          <button type="button" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>{mode === 'login' ? 'Create an account' : 'I already have an account'}</button>
          {mode === 'login' && <button type="button" onClick={reset}>Forgot password?</button>}
        </div>
      </form>
    </div>
  );
}
