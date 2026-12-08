import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Phone, Mail, Globe, FlaskConical } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { Field, Spinner, Empty } from '../components/Common';
import { MapPicker } from '../components/Map';

export const ORG_TYPES = ['NGO', 'Shelter', 'Veterinary Clinic', 'Volunteer', 'Welfare Organisation'];

export default function Rescue() {
  const { user } = useAuth();
  const [orgs, setOrgs] = useState(null);
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [show, setShow] = useState(false);

  const load = () => supabase.from('rescue_orgs').select('*').eq('status', 'verified').order('name').then(({ data }) => setOrgs(data || []));
  useEffect(() => { load(); }, []);

  const list = (orgs || []).filter((o) => (!type || o.org_type === type) && (!q || `${o.name} ${o.city} ${o.services}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="text-4xl font-extrabold">Animal Rescue Network</h1><p className="mt-2 text-cocoa-soft">NGOs, shelters, vets and volunteers. Only admin-verified organisations are listed.</p></div>
        <div className="flex gap-3"><Link to="/emergency" className="btn !bg-red-600 text-white">Report emergency</Link><button onClick={() => setShow(!show)} className="btn-primary">Register your organisation</button></div>
      </div>
      {show && <RegisterOrg user={user} onDone={() => setShow(false)} />}
      <div className="card my-6 grid gap-3 md:grid-cols-2">
        <input className="input" placeholder="Search name, city or service" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" value={type} onChange={(e) => setType(e.target.value)}><option value="">All types</option>{ORG_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
      </div>
      {!orgs ? <Spinner /> : list.length === 0 ? <Empty>No verified organisations listed yet. Registrations appear after admin verification.</Empty> : (
        <div className="grid gap-5 md:grid-cols-2">{list.map((o) => (
          <article key={o.id} className="card space-y-2">
            <div className="flex flex-wrap items-center gap-2"><span className="badge bg-sand">{o.org_type}</span><span className="badge bg-green-100 text-green-700"><BadgeCheck className="mr-1 inline h-3 w-3" />Verified</span>{o.is_demo && <span className="badge bg-sand"><FlaskConical className="mr-1 inline h-3 w-3" />Demo</span>}</div>
            <h2 className="text-xl font-extrabold">{o.name}</h2>
            <p className="text-sm text-cocoa-soft">{o.services}</p>
            <p className="text-sm">{[o.address, o.city].filter(Boolean).join(', ')}</p>
            <div className="flex flex-wrap gap-4 pt-2 text-sm font-bold text-nova">
              {o.phone && <a href={`tel:${o.phone}`} className="flex items-center gap-1"><Phone className="h-4 w-4" />Call</a>}
              {o.email && <a href={`mailto:${o.email}`} className="flex items-center gap-1"><Mail className="h-4 w-4" />Email</a>}
              {o.website && <a href={o.website} target="_blank" rel="noreferrer" className="flex items-center gap-1"><Globe className="h-4 w-4" />Website</a>}
            </div>
          </article>))}
        </div>
      )}
    </div>
  );
}

function RegisterOrg({ user, onDone }) {
  const [f, setF] = useState({ name: '', org_type: 'NGO', city: 'Bengaluru', address: '', services: '', phone: '', email: '', website: '' });
  const [pos, setPos] = useState(null);
  const [msg, setMsg] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  if (!user) return <div className="card mt-6"><Link to="/login" state={{ from: '/rescue' }} className="btn-primary">Sign in to register</Link></div>;
  async function submit(e) {
    e.preventDefault();
    const { error } = await supabase.from('rescue_orgs').insert({ ...f, owner_id: user.id, lat: pos?.[0], lng: pos?.[1], status: 'pending' });
    setMsg(error ? error.message : 'Submitted. An admin will verify your organisation before it is listed.');
    if (!error) setTimeout(onDone, 2500);
  }
  return (
    <form onSubmit={submit} className="card mt-6 space-y-4">
      <h2 className="text-xl font-extrabold">Register your organisation</h2>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Organisation name"><input required className="input" value={f.name} onChange={set('name')} /></Field>
        <Field label="Type"><select className="input" value={f.org_type} onChange={set('org_type')}>{ORG_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="City"><input required className="input" value={f.city} onChange={set('city')} /></Field>
        <Field label="Address (business address only)"><input className="input" value={f.address} onChange={set('address')} /></Field>
        <Field label="Phone"><input required className="input" value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Email"><input type="email" className="input" value={f.email} onChange={set('email')} /></Field>
        <Field label="Website"><input className="input" value={f.website} onChange={set('website')} placeholder="https://" /></Field>
        <Field label="Services"><input required className="input" value={f.services} onChange={set('services')} placeholder="Rescue, ambulance, sterilisation, adoption…" /></Field>
      </div>
      <MapPicker value={pos} onChange={setPos} height={220} />
      {msg && <p className="rounded-2xl bg-sand p-3 text-sm">{msg}</p>}
      <button className="btn-primary">Submit for verification</button>
    </form>
  );
}
