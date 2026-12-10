import { useEffect, useState, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { CircleCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { Field, PhotoInput, PetCard, Empty, Spinner } from '../components/Common';
import { MapPicker } from '../components/Map';
import { useToast } from '../components/Toast';
import { useNotifications } from '../lib/notifications';
import { registerPetWithAi, verifyRegisteredPetWithAi } from '../lib/ai';
import { alertsState, disableAlerts, enableAlerts } from '../lib/push';
import { useInstall } from '../lib/install';
import { SPECIES_CODES, compressImage, copyText, esc, fmtDate, placeholderImg } from '../lib/util';

const TABS = [['profile', 'My Profile'], ['pets', 'My Pets'], ['lost', 'Lost Reports'], ['found', 'Found Reports'], ['sightings', 'My Sightings'], ['matches', 'AI Matches'],
  ['qr', 'QR Codes'], ['scans', 'QR Scan History'], ['notifications', 'Notifications'], ['messages', 'Messages'], ['saved', 'Saved Pets'], ['settings', 'Settings']];
export default function Dashboard() {
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') || 'profile';
  return (
    <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 md:grid-cols-[220px_1fr]">
      <nav className="flex gap-2 overflow-x-auto md:flex-col md:overflow-visible">
        {TABS.map(([k, t]) => <button key={k} onClick={() => setSp({ tab: k })} className={`whitespace-nowrap rounded-full px-4 py-2 text-left text-sm font-bold ${tab === k ? 'bg-nova text-white' : 'bg-white hover:text-nova'}`}>{t}</button>)}
      </nav>
      <div className="min-w-0">{{ profile: <Profile />, pets: <Pets />, lost: <Reports kind="lost" />, found: <Reports kind="found" />, sightings: <Sightings />, matches: <Matches />, qr: <Qr />, scans: <Scans />, notifications: <Notifs />, messages: <Messages />, saved: <Saved />, settings: <Settings /> }[tab]}</div>
    </div>
  );
}

const H = ({ children }) => <h1 className="mb-6 text-3xl font-extrabold">{children}</h1>;
const MAX_PETS_PER_ACCOUNT = 5;

function useRows(fn, deps = []) {
  const [rows, setRows] = useState(null);
  const reload = useCallback(() => fn().then(({ data }) => setRows(data || [])), deps); // eslint-disable-line
  useEffect(() => { reload(); }, [reload]);
  return [rows, reload];
}

function Profile() {
  const { user, profile, refreshProfile } = useAuth();
  const [f, setF] = useState({ full_name: profile?.full_name || '', phone: profile?.phone || '', city: profile?.city || '' });
  const [msg, setMsg] = useState('');
  async function save(e) { e.preventDefault(); const { error } = await supabase.from('profiles').update(f).eq('id', user.id); setMsg(error ? error.message : 'Saved.'); refreshProfile(); }
  return <><H>My Profile</H><form onSubmit={save} className="card max-w-lg space-y-4">
    <Field label="Email"><input className="input" disabled value={user.email} /></Field>
    <Field label="Full name"><input className="input" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></Field>
    <Field label="Phone" hint="Private"><input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
    <Field label="City"><input className="input" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>
    {msg && <p className="text-sm">{msg}</p>}<button className="btn-primary">Save profile</button></form></>;
}

function Pets() {
  const { user } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const [verifying, setVerifying] = useState('');
  const [verifyErrors, setVerifyErrors] = useState({});
  const [rows, reload] = useRows(() => supabase.from('pets').select('id,name,species,breed,color,marks,photo_url,license_no,ai_verified_at').eq('owner_id', user.id).order('created_at', { ascending: false }));
  const [f, setF] = useState({ name: '', breed: '', color: '', gender: '', marks: '' });
  const [files, setFiles] = useState([]);
  const [err, setErr] = useState('');
  const petLimitReached = rows?.length >= MAX_PETS_PER_ACCOUNT;
  async function add(e) {
    e.preventDefault(); setErr('');
    if (petLimitReached) return setErr(`Each account can register up to ${MAX_PETS_PER_ACCOUNT} pets.`);
    if (!files.length) return setErr('Add at least one clear photo. AI uses it to verify the pet and to match it if it is ever lost.');
    try {
      setBusy('Self-hosted AI is identifying your pet from the photos…');
      const prepared = await Promise.all(files.map((x) => compressImage(x)));
      const data = await registerPetWithAi(prepared, f);
      const { data: n } = await supabase.rpc('process_pet', { pid: data.id });
      toast(n > 0 ? `${data.name} registered as ${data.species}. ${n} found pet${n > 1 ? 's look' : ' looks'} similar, check your alerts.` : `${data.name} registered as ${data.species}. License ${data.license_no}`, { type: 'success' });
      setF({ name: '', breed: '', color: '', gender: '', marks: '' }); setFiles([]); reload();
    } catch (x) { setErr(x.message); } finally { setBusy(''); }
  }
  async function verify(pet, selectedFiles = []) {
    setVerifying(pet.id); setVerifyErrors((errors) => ({ ...errors, [pet.id]: '' }));
    try {
      const prepared = await Promise.all(selectedFiles.map((file) => compressImage(file)));
      await verifyRegisteredPetWithAi(pet.id, prepared);
      toast(`${pet.name} passed the AI check and is now eligible for the public pet directory.`, { type: 'success' });
      reload();
    } catch (x) { setVerifyErrors((errors) => ({ ...errors, [pet.id]: x.message })); } finally { setVerifying(''); }
  }
  return <><H>My Registered Pets</H>
    <form onSubmit={add} className="card mb-6 space-y-4"><h2 className="font-extrabold">Register a pet</h2>
      <div className="grid gap-4 md:grid-cols-3">
        <Field label="Pet name"><input required maxLength={60} className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Colour"><input required maxLength={80} className="input" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} /></Field>
        <Field label="Gender"><select required className="input" value={f.gender} onChange={(e) => setF({ ...f, gender: e.target.value })}><option value="">Select gender</option><option>Female</option><option>Male</option><option>Unknown</option></select></Field>
        <Field label="Breed (optional; dogs only)" hint="Leave blank for cats, cows, or other animals."><input maxLength={80} className="input" value={f.breed} onChange={(e) => setF({ ...f, breed: e.target.value })} /></Field>
        <Field label="What makes your pet unique?" hint="Required: describe markings or features that help identify your pet."><input required maxLength={300} className="input" value={f.marks} onChange={(e) => setF({ ...f, marks: e.target.value })} placeholder="For example: white paws, black patch over one eye" /></Field>
      </div>
      <PhotoInput files={files} setFiles={setFiles} max={3} required />
      <p className="text-xs text-cocoa-soft">Register up to {MAX_PETS_PER_ACCOUNT} pets per account{rows ? ` (${rows.length}/${MAX_PETS_PER_ACCOUNT} registered)` : ''}. Add a clear, well-lit photo with your pet visible and in focus. For better matching, you can add up to 3 photos showing its face, side, and full body. AI identifies the animal type from the photos and checks that they show the same type; the identified type appears on your pet listing.</p>
      <p className="text-xs text-cocoa-soft">After verification, the pet’s name, AI-identified species, optional dog breed, colour, gender, photo, and license are public. Your email, contact details, and precise location are not shown.</p>
      {petLimitReached && <p className="rounded-2xl bg-amber-100 p-3 text-sm text-amber-800">You have reached the 5-pet limit for this account.</p>}
      {err && <p className="rounded-2xl bg-red-100 p-3 text-sm text-red-700">{err}</p>}<button className="btn-primary" disabled={!!busy || !rows || petLimitReached}>{busy || 'Register & create QR tag'}</button></form>
    {!rows ? <Spinner /> : rows.length === 0 ? <Empty>No pets registered yet.</Empty> : <div className="grid gap-4 md:grid-cols-2">{rows.map((p) => (
      <div key={p.id} className="card flex gap-4 !p-4"><img src={p.photo_url || placeholderImg} alt="" className="h-24 w-24 rounded-2xl object-cover" /><div className="min-w-0 flex-1"><p className="text-lg font-extrabold">{p.name}</p><p className="text-sm text-cocoa-soft">{[p.species, p.breed, p.color].filter(Boolean).join(' · ')}</p>{p.marks && <p className="mt-1 text-xs text-cocoa-soft">Unique features: {p.marks}</p>}
        {p.ai_verified_at && <button className="block max-w-full truncate font-mono text-xs font-bold text-nova" title="Copy license number" onClick={async () => toast((await copyText(p.license_no)) ? 'License copied' : p.license_no, { type: 'success' })}>🪪 {p.license_no}</button>}
        {p.ai_verified_at ? <span className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-green-100 px-3 py-1 text-sm font-bold text-green-800" title="AI identified the animal in this photo; it does not verify identity or ownership"><CircleCheck className="h-5 w-5" aria-hidden="true" />AI identified: {p.species}</span> : <div className="mt-2 space-y-2">
          <span className="badge bg-amber-100 text-amber-800">Not publicly listed until verified</span>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-ghost !px-3 !py-1 text-xs" disabled={!!verifying} onClick={() => verify(p)}>{verifying === p.id ? 'Checking…' : 'Verify saved photo'}</button>
            <label className="btn-ghost !px-3 !py-1 text-xs">Upload new verification photo(s)<input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { const selected = Array.from(e.target.files || []); if (selected.length > 3) setVerifyErrors((errors) => ({ ...errors, [p.id]: 'Choose no more than 3 photos.' })); else if (selected.length) verify(p, selected); e.target.value = ''; }} /></label>
          </div>
          {verifyErrors[p.id] && <p className="text-xs text-red-700">{verifyErrors[p.id]}</p>}
        </div>}
        <div className="mt-1 flex gap-4 text-sm font-bold"><Link className="text-nova" to={`/report/lost?pet=${p.id}`}>Report lost</Link>
        <button className="text-red-600" onClick={async () => { if (confirm(`Delete ${p.name} and its QR tag?`)) { await supabase.from('pets').delete().eq('id', p.id); reload(); } }}>Delete</button></div></div></div>))}</div>}</>;
}

function Reports({ kind }) {
  const { user } = useAuth();
  const table = kind === 'lost' ? 'lost_reports' : 'found_reports';
  const [rows, reload] = useRows(() => supabase.from(table).select('*').eq('owner_id', user.id).order('created_at', { ascending: false }), [kind]);
  const [edit, setEdit] = useState(null);
  async function save(e) { e.preventDefault(); const { id, description, marks, collar } = edit; await supabase.from(table).update({ description, marks, collar }).eq('id', id); setEdit(null); reload(); }
  return <><H>My {kind === 'lost' ? 'Lost' : 'Found'} Reports</H>
    <Link to={`/report/${kind}`} className="btn-primary mb-6">+ New report</Link>
    {!rows ? <Spinner /> : rows.length === 0 ? <Empty>No reports yet.</Empty> : <div className="space-y-4">{rows.map((r) => (
      <div key={r.id}><PetCard kind={kind} r={r} layout="list" />
        <div className="mt-2 flex gap-4 text-sm font-bold"><span>Status: {r.status}</span><button className="text-nova" onClick={() => setEdit(r)}>Edit</button>
          <button className="text-red-600" onClick={async () => { if (confirm('Delete this report?')) { await supabase.from(table).delete().eq('id', r.id); reload(); } }}>Delete</button></div></div>))}</div>}
    {edit && <form onSubmit={save} className="card fixed inset-x-4 top-24 z-50 mx-auto max-w-lg space-y-3 shadow-2xl"><h2 className="font-extrabold">Edit {edit.report_code}</h2>
      <Field label="Identification marks"><input className="input" value={edit.marks || ''} onChange={(e) => setEdit({ ...edit, marks: e.target.value })} /></Field>
      <Field label="Collar"><input className="input" value={edit.collar || ''} onChange={(e) => setEdit({ ...edit, collar: e.target.value })} /></Field>
      <Field label="Description"><textarea rows={3} className="input" value={edit.description || ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
      <div className="flex gap-3"><button className="btn-primary">Save</button><button type="button" className="btn-ghost" onClick={() => setEdit(null)}>Cancel</button></div></form>}</>;
}

function Sightings() {
  const { user } = useAuth();
  const [rows, reload] = useRows(() => supabase.from('sightings').select('*').eq('reporter_id', user.id).order('seen_at', { ascending: false }));
  return <><H>My Sightings</H>{!rows ? <Spinner /> : rows.length === 0 ? <Empty>You have not reported any sightings.</Empty> : <div className="space-y-3">{rows.map((s) => <div key={s.id} className="card flex items-center justify-between !p-4"><div><p className="font-bold">{fmtDate(s.seen_at)}</p><p className="text-sm text-cocoa-soft">{s.description}</p></div><div className="flex gap-3 text-sm font-bold">{s.lost_report_id && <Link className="text-nova" to={`/pets/lost/${s.lost_report_id}`}>View report</Link>}<button className="text-red-600" onClick={async () => { await supabase.from('sightings').delete().eq('id', s.id); reload(); }}>Delete</button></div></div>)}</div>}</>;
}

function Matches() {
  const [rows] = useRows(() => supabase.from('ai_matches').select('*, lost:lost_reports(pet_name,species), found:found_reports(id,breed,species,photos,locality,city)').order('score', { ascending: false }));
  return <><H>My AI Matches</H><p className="mb-4 text-sm text-cocoa-soft">Suggestions based on photo similarity. They are not confirmed identities. <Link to="/match" className="font-bold text-nova">Run a manual photo match →</Link></p>
    {!rows ? <Spinner /> : rows.length === 0 ? <Empty>No matches yet. You will be notified when a similar pet is reported.</Empty> : <div className="space-y-3">{rows.map((m) => (
      <Link key={m.id} to={`/pets/found/${m.found?.id}`} className="card flex gap-4 !p-4"><img src={m.found?.photos?.[0] || placeholderImg} alt="" className="h-20 w-20 rounded-2xl object-cover" /><div><span className="badge bg-amber-100 text-amber-700">{m.category}</span><p className="font-extrabold">{Math.round(m.similarity * 100)}% similar to {m.lost?.pet_name || m.lost?.species}</p><p className="text-sm text-cocoa-soft">{m.found?.locality || m.found?.city}{m.distance_km != null && ` · ${m.distance_km.toFixed(1)} km`}</p></div></Link>))}</div>}</>;
}

function Qr() {
  const [rows] = useRows(() => supabase.from('qr_codes').select('*, pet:pets(name,species,breed,photo_url,license_no)').order('created_at', { ascending: false }));
  return <><H>My QR Codes</H><p className="mb-4 text-sm text-cocoa-soft">Print the card and attach the tag to your pet&apos;s collar. Scanning opens a privacy-safe page. Your phone number is never shown.</p>
    {!rows ? <Spinner /> : rows.length === 0 ? <Empty>Register a pet to create its QR tag.</Empty> : <div className="grid gap-5 md:grid-cols-2">{rows.map((q) => <QrCard key={q.id} q={q} />)}</div>}</>;
}

function QrCard({ q }) {
  const [src, setSrc] = useState('');
  const url = `${window.location.origin}/q/${q.code}`;
  useEffect(() => { QRCode.toDataURL(url, { width: 512, margin: 2, color: { dark: '#3E2723', light: '#FFFFFF' } }).then(setSrc); }, [url]);
  const toggle = async () => { await supabase.from('qr_codes').update({ active: !q.active }).eq('id', q.id); location.reload(); };
  const print = () => {
    const w = window.open('', '_blank');
    w.document.write(`<html><body style="font-family:sans-serif;display:grid;place-items:center;height:100vh"><div style="border:3px solid #F97316;border-radius:24px;padding:24px;width:340px;text-align:center"><h2 style="margin:0">PetNova</h2><p>If found, please scan</p><img src="${src}" width="240"/><h1 style="margin:8px 0">${esc(q.pet.name)}</h1><p style="font-family:monospace;font-weight:bold;margin:0">${esc(q.pet.license_no)}</p><p style="font-size:12px">${esc(url)}</p></div><script>onload=()=>print()<\/script></body></html>`);
    w.document.close();
  };
  return <div className="card space-y-3 text-center"><p className="text-xl font-extrabold">{q.pet.name}</p><p className="font-mono text-xs font-bold text-nova">{q.pet.license_no}</p>{src && <img src={src} alt={`QR for ${q.pet.name}`} className="mx-auto h-48 w-48" />}
    <p className="break-all text-xs text-cocoa-soft">{url}</p>
    <div className="flex flex-wrap justify-center gap-2"><a download={`petnova-${q.pet.name}.png`} href={src} className="btn-ghost !px-4 !py-2 text-sm">Download</a><button onClick={print} className="btn-ghost !px-4 !py-2 text-sm">Print ID card</button><button onClick={toggle} className="btn-ghost !px-4 !py-2 text-sm">{q.active ? 'Deactivate' : 'Activate'}</button></div></div>;
}

function Scans() {
  const [rows] = useRows(() => supabase.from('qr_scans').select('*, qr:qr_codes(pet:pets(name))').order('scanned_at', { ascending: false }).limit(100));
  return <><H>QR Scan History</H>{!rows ? <Spinner /> : rows.length === 0 ? <Empty>No scans yet.</Empty> : <div className="space-y-3">{rows.map((s) => <div key={s.id} className="card !p-4"><p className="font-bold">{s.qr?.pet?.name} · {fmtDate(s.scanned_at)}</p>{s.note && <p className="text-sm">“{s.note}” {s.finder_name && `– ${s.finder_name}`}</p>}{s.lat != null && <a className="text-sm font-bold text-nova" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${s.lat}&mlon=${s.lng}#map=16/${s.lat}/${s.lng}`}>View scan location</a>}</div>)}</div>}</>;
}

function Notifs() {
  const { user } = useAuth();
  const { unread, refresh } = useNotifications();
  const [rows, reload] = useRows(() => supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(100));
  useEffect(() => { reload(); }, [unread, reload]);   // the provider's live subscription bumps `unread` on every new alert
  const open = async (n) => { await supabase.from('notifications').update({ read: true }).eq('id', n.id); reload(); refresh(); };
  return <><H>Notifications</H><button className="mb-4 text-sm font-bold text-nova" onClick={async () => { await supabase.from('notifications').update({ read: true }).eq('user_id', user.id).eq('read', false); reload(); refresh(); }}>Mark all read</button>
    {!rows ? <Spinner /> : rows.length === 0 ? <Empty>You are all caught up.</Empty> : <div className="space-y-3">{rows.map((n) => <Link key={n.id} to={n.link || '#'} onClick={() => open(n)} className={`card block !p-4 ${n.read ? 'opacity-60' : 'border-l-4 border-nova'}`}><p className="font-extrabold">{n.title}</p><p className="text-sm text-cocoa-soft">{n.body}</p><p className="mt-1 text-xs">{fmtDate(n.created_at)}</p></Link>)}</div>}</>;
}

function Messages() {
  const { user } = useAuth();
  const [rows, reload] = useRows(() => supabase.from('messages').select('*').or(`to_user.eq.${user.id},from_user.eq.${user.id}`).order('created_at', { ascending: false }).limit(100));
  const [reply, setReply] = useState({});
  return <><H>Messages</H>{!rows ? <Spinner /> : rows.length === 0 ? <Empty>No messages yet.</Empty> : <div className="space-y-3">{rows.map((m) => {
    const incoming = m.to_user === user.id;
    return <div key={m.id} className={`card !p-4 ${incoming ? '' : 'bg-sand'}`}><p className="text-xs font-bold text-cocoa-soft">{incoming ? 'Received' : 'Sent'} · {fmtDate(m.created_at)}</p><p>{m.body}</p>
      {m.kind && <Link className="text-sm font-bold text-nova" to={`/pets/${m.kind}/${m.report_id}`}>View report</Link>}
      {incoming && <form className="mt-2 flex gap-2" onSubmit={async (e) => { e.preventDefault(); await supabase.from('messages').insert({ from_user: user.id, to_user: m.from_user, kind: m.kind, report_id: m.report_id, body: reply[m.id] }); setReply({ ...reply, [m.id]: '' }); reload(); }}>
        <input className="input" required placeholder="Reply…" value={reply[m.id] || ''} onChange={(e) => setReply({ ...reply, [m.id]: e.target.value })} /><button className="btn-primary !px-4">Send</button></form>}</div>; })}</div>}</>;
}

function Saved() {
  const [items, setItems] = useState(null);
  useEffect(() => { (async () => {
    const { data } = await supabase.from('saved_pets').select('*');
    const out = [];
    for (const s of data || []) { const { data: r } = await supabase.from(s.kind === 'lost' ? 'lost_reports' : 'found_reports').select('*').eq('id', s.report_id).maybeSingle(); if (r) out.push({ kind: s.kind, r }); }
    setItems(out);
  })(); }, []);
  return <><H>Saved Pets</H>{!items ? <Spinner /> : items.length === 0 ? <Empty>Tap “Save” on any pet page to keep it here.</Empty> : <div className="grid gap-5 md:grid-cols-2">{items.map((i) => <PetCard key={i.r.id} kind={i.kind} r={i.r} />)}</div>}</>;
}

function Settings() {
  const { user, profile, refreshProfile, signOut } = useAuth();
  const toast = useToast();
  const { standalone, isIOS, canInstall, install } = useInstall();
  const [radius, setRadius] = useState(profile?.alert_radius_km || 5);
  const [pos, setPos] = useState(profile?.lat ? [profile.lat, profile.lng] : null);
  const [alerts, setAlerts] = useState('off');
  const [msg, setMsg] = useState('');
  useEffect(() => { alertsState().then(setAlerts); }, []);

  async function save() {
    const { error } = await supabase.from('profiles').update({ alert_radius_km: radius, lat: pos?.[0] ?? null, lng: pos?.[1] ?? null }).eq('id', user.id);
    setMsg(error ? error.message : 'Alert settings saved.'); refreshProfile();
  }
  async function turnOn() {
    try { const mode = await enableAlerts(user.id); setAlerts('on'); toast(mode === 'push' ? 'Phone alerts are on, even when PetNova is closed.' : 'Alerts are on while PetNova is open in your browser.', { type: 'success' }); }
    catch (x) { toast(x.message, { type: 'error' }); alertsState().then(setAlerts); }
  }
  async function turnOff() { await disableAlerts(); toast('Phone alerts turned off for this device.'); setAlerts('off'); }

  return <><H>Account Settings</H>
    <div className="max-w-xl space-y-6">
      <div className="card space-y-3">
        <h2 className="font-extrabold">📱 Phone notifications &amp; app</h2>
        <p className="text-sm text-cocoa-soft">Get an alert on this phone when a pet is reported lost nearby, a match is found for your pet, or someone scans your pet&apos;s tag.</p>
        {alerts === 'unsupported' && <p className="rounded-2xl bg-sand p-3 text-sm">This browser cannot show notifications. On iPhone, first add PetNova to your Home Screen (Share, then Add to Home Screen), then open it from there.</p>}
        {alerts === 'denied' && <p className="rounded-2xl bg-sand p-3 text-sm">Notifications are blocked for this site. Allow them in your browser or phone settings, then come back.</p>}
        {alerts === 'off' && <button className="btn-primary" onClick={turnOn}>Enable alerts on this device</button>}
        {alerts === 'on' && <div className="flex items-center gap-3"><span className="badge bg-green-100 text-green-700">Alerts on</span><button className="text-sm font-bold text-nova" onClick={turnOff}>Turn off</button></div>}
        {!standalone && canInstall && <button className="btn-ghost" onClick={install}>Install PetNova on your home screen</button>}
        {!standalone && !canInstall && isIOS && <p className="text-sm text-cocoa-soft">To install on iPhone: tap Share, then <b>Add to Home Screen</b>.</p>}
        {standalone && <p className="text-sm text-cocoa-soft">✓ Installed as an app.</p>}
      </div>
      <div className="card space-y-4">
        <h2 className="font-extrabold">Nearby pet alerts</h2>
        <p className="text-sm text-cocoa-soft">Pick an approximate area, such as your neighbourhood centre. You will be notified about new lost and found reports inside the radius.</p>
        <Field label="Alert radius"><select className="input" value={radius} onChange={(e) => setRadius(Number(e.target.value))}>{[1, 5, 10, 25].map((r) => <option key={r} value={r}>{r} km</option>)}</select></Field>
        <MapPicker value={pos} onChange={setPos} height={240} />
        {msg && <p className="text-sm">{msg}</p>}<div className="flex gap-3"><button className="btn-primary" onClick={save}>Save</button><button className="btn-ghost" onClick={signOut}>Sign out</button></div>
      </div>
    </div></>;
}
