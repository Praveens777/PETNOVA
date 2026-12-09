import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { Field } from '../components/Common';

export default function ResetPassword() {
  const { passwordRecovery, finishPasswordRecovery } = useAuth();
  const nav = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setMsg('');
    if (password.length < 8) return setMsg('Use at least 8 characters for your new password.');
    if (password !== confirm) return setMsg('The passwords do not match.');
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) return setMsg(error.message);
      finishPasswordRecovery();
      nav('/dashboard', { replace: true });
    } catch (error) {
      setMsg(error instanceof Error ? error.message : 'Could not update your password. Open the latest reset link and try again.');
    } finally {
      setBusy(false);
    }
  }

  if (!passwordRecovery) {
    return <div className="mx-auto max-w-md px-4 py-16"><div className="card space-y-4">
      <h1 className="text-3xl font-extrabold">Password reset link needed</h1>
      <p className="text-cocoa-soft">Request a new link from the sign-in page, then open it in this browser.</p>
      <Link className="btn-primary block text-center" to="/login">Back to sign in</Link>
    </div></div>;
  }

  return <div className="mx-auto max-w-md px-4 py-16">
    <form onSubmit={submit} className="card space-y-4">
      <h1 className="text-3xl font-extrabold">Choose a new password</h1>
      <Field label="New password"><input type="password" minLength={8} autoComplete="new-password" required className="input" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      <Field label="Confirm new password"><input type="password" minLength={8} autoComplete="new-password" required className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
      {msg && <p role="alert" className="rounded-2xl bg-sand p-3 text-sm">{msg}</p>}
      <button className="btn-primary w-full" disabled={busy}>{busy ? 'Updating…' : 'Update password'}</button>
    </form>
  </div>;
}
