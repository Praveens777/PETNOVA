import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Siren } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { Field, PhotoInput } from '../components/Common';
import { MapPicker } from '../components/Map';
import { SPECIES, uploadPhotos, haversine } from '../lib/util';

export default function Emergency() {
  const { user, profile } = useAuth();
  const [f, setF] = useState({ kind: 'Injured', species: 'Dog', description: '', city: 'Bengaluru', contact_name: profile?.full_name || '', contact_phone: profile?.phone || '' });
  const [files, setFiles] = useState([]);
  const [pos, setPos] = useState(null);
  const [orgs, setOrgs] = useState([]);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  useEffect(() => { supabase.from('rescue_orgs').select('*').eq('status', 'verified').then(({ data }) => setOrgs(data || [])); }, []);
  const nearby = orgs.map((o) => ({ ...o, d: pos && o.lat != null ? haversine(pos[0], pos[1], o.lat, o.lng) : null })).sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9)).slice(0, 5);

  async function submit(e) {
    e.preventDefault(); setErr('');
    if (!pos) return setErr('Please mark the animal’s location on the map.');
    try {
      const [photo] = files.length ? await uploadPhotos(files.slice(0, 1), user.id, 'emergency') : [null];
      const { error } = await supabase.from('emergency_reports').insert({ ...f, reporter_id: user.id, photo, lat: pos[0], lng: pos[1] });
      if (error) throw error; setDone(true);
    } catch (x) { setErr(x.message); }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-12">
      <h1 className="flex items-center gap-3 text-4xl font-extrabold"><Siren className="text-red-600" />Emergency Rescue</h1>
      <p className="text-cocoa-soft">For injured, abandoned or trapped animals. If an animal is in immediate danger, also call a local rescue number or vet from the list below.</p>

      {done ? <div className="card bg-green-50 text-green-800"><b>Emergency report submitted.</b> Verified rescue organisations can now see it. Stay safe and stay with the animal if you can.</div> : !user ? (
        <div className="card"><Link to="/login" state={{ from: '/emergency' }} className="btn-primary">Sign in to report</Link></div>
      ) : (
        <form onSubmit={submit} className="card space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Situation"><select className="input" value={f.kind} onChange={set('kind')}>{['Injured', 'Abandoned', 'Trapped', 'Urgent rescue'].map((k) => <option key={k}>{k}</option>)}</select></Field>
            <Field label="Animal"><select className="input" value={f.species} onChange={set('species')}>{SPECIES.map((s) => <option key={s}>{s}</option>)}</select></Field>
            <Field label="Your name"><input required className="input" value={f.contact_name} onChange={set('contact_name')} /></Field>
            <Field label="Phone"><input required className="input" value={f.contact_phone} onChange={set('contact_phone')} /></Field>
          </div>
          <Field label="Describe what is happening"><textarea required rows={3} className="input" value={f.description} onChange={set('description')} /></Field>
          <PhotoInput files={files} setFiles={setFiles} max={1} />
          <MapPicker value={pos} onChange={setPos} />
          {err && <p className="rounded-2xl bg-red-100 p-3 text-sm text-red-700">{err}</p>}
          <button className="btn w-full !bg-red-600 text-white">Send emergency report</button>
        </form>
      )}

      <div>
        <h2 className="mb-3 text-2xl font-extrabold">{pos ? 'Nearest verified rescue partners' : 'Verified rescue partners'}</h2>
        {nearby.length === 0 ? <div className="card text-cocoa-soft">No verified organisations yet. <Link to="/rescue" className="font-bold text-nova">Browse the directory</Link>.</div> : (
          <div className="grid gap-4 md:grid-cols-2">{nearby.map((o) => <div key={o.id} className="card !p-4"><p className="font-extrabold">{o.name}</p><p className="text-sm text-cocoa-soft">{o.org_type}{o.d != null && ` · ${o.d.toFixed(1)} km`}</p>{o.phone && <a href={`tel:${o.phone}`} className="font-bold text-nova">Call {o.phone}</a>}</div>)}</div>
        )}
      </div>
    </div>
  );
}
