import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Bookmark, Eye, MessageCircle, PartyPopper } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { StatusBadge, ShareButton, Spinner, Empty } from '../components/Common';
import { PetMap } from '../components/Map';
import { fmtDate, placeholderImg } from '../lib/util';

export default function PetDetails() {
  const { kind, id } = useParams();
  const [sp] = useSearchParams();
  const { user } = useAuth();
  const [r, setR] = useState(null);
  const [sightings, setSightings] = useState([]);
  const [img, setImg] = useState(0);
  const [msg, setMsg] = useState('');
  const [info, setInfo] = useState('');
  const [saved, setSaved] = useState(false);
  const table = kind === 'lost' ? 'lost_reports' : 'found_reports';
  const lost = kind === 'lost';

  const load = () => supabase.from(table).select('*').eq('id', id).maybeSingle().then(({ data }) => setR(data || false));
  useEffect(() => {
    load();
    if (lost) supabase.from('sightings').select('*').eq('lost_report_id', id).order('seen_at', { ascending: false }).then(({ data }) => setSightings(data || []));
    if (user) supabase.from('saved_pets').select('report_id').eq('user_id', user.id).eq('report_id', id).then(({ data }) => setSaved(!!data?.length));
  }, [id, kind, user]); // eslint-disable-line

  if (r === null) return <Spinner />;
  if (r === false) return <Empty>This report was not found or is no longer public.</Empty>;
  const mine = user?.id === r.owner_id;
  const title = lost ? r.pet_name || `Missing ${r.species}` : `Found ${r.breed || r.species}`;
  const date = lost ? r.last_seen : r.found_at;

  async function send(e) {
    e.preventDefault();
    const { error } = await supabase.rpc('send_report_message', { k: kind, rid: id, msg });
    setInfo(error ? error.message : 'Message sent. The owner will be notified.'); if (!error) setMsg('');
  }
  async function toggleSave() {
    if (!user) return setInfo('Sign in to save pets.');
    if (saved) await supabase.from('saved_pets').delete().match({ user_id: user.id, kind, report_id: id });
    else await supabase.from('saved_pets').insert({ user_id: user.id, kind, report_id: id });
    setSaved(!saved);
  }
  async function markReunited() {
    if (!confirm('Mark this pet as reunited?')) return;
    await supabase.from(table).update({ status: 'reunited' }).eq('id', id); load();
  }

  const rows = [['Report ID', r.report_code], ['Animal', r.species], ['Breed', r.breed], ['Age', r.age], ['Gender', r.gender], ['Colour', r.color], ['Identification marks', r.marks], ['Collar', r.collar],
    lost && ['Microchip ID', r.microchip], !lost && ['Condition', r.condition], !lost && ['Finder has the pet', r.has_pet ? 'Yes' : 'No'], [lost ? 'Last seen' : 'Found', fmtDate(date)],
    ['Location', [r.locality, r.landmark, r.city].filter(Boolean).join(', ')]].filter((x) => x && x[1]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      {sp.get('new') && <div className="mb-6 rounded-3xl bg-green-100 p-5 text-green-800"><b>Report published.</b> Share it on WhatsApp now, the first hours matter most. Any AI suggestions will appear in your dashboard.</div>}
      <div className="grid gap-8 lg:grid-cols-2">
        <div>
          <img src={r.photos?.[img] || placeholderImg} alt={title} className="aspect-[4/3] w-full rounded-3xl object-cover shadow-card" />
          <div className="mt-3 flex gap-2">{r.photos?.map((p, i) => <button key={p} onClick={() => setImg(i)}><img src={p} alt="" className={`h-16 w-16 rounded-xl object-cover ${i === img ? 'ring-2 ring-nova' : ''}`} /></button>)}</div>
        </div>
        <div className="space-y-5">
          <div className="flex items-center gap-2"><StatusBadge kind={kind} status={r.status} />{r.is_demo && <span className="badge bg-sand">Demo data</span>}{r.status === 'rejected' && <span className="badge bg-red-100 text-red-700">Rejected</span>}</div>
          <h1 className="text-4xl font-extrabold">{title}</h1>
          <dl className="card divide-y divide-cocoa/10 !p-2">{rows.map(([k, v]) => <div key={k} className="grid grid-cols-3 gap-2 px-4 py-2 text-sm"><dt className="font-bold text-cocoa-soft">{k}</dt><dd className="col-span-2">{v}</dd></div>)}</dl>
          {r.description && <p className="text-cocoa-soft">{r.description}</p>}
          <div className="flex flex-wrap gap-3">
            <ShareButton kind={kind} r={r} />
            <button onClick={toggleSave} className="btn-ghost"><Bookmark className={`h-4 w-4 ${saved ? 'fill-nova text-nova' : ''}`} />{saved ? 'Saved' : 'Save'}</button>
            {lost && r.status === 'approved' && <Link to={`/sighting/${id}`} className="btn-ghost"><Eye className="h-4 w-4" />I saw this pet</Link>}
            {mine && r.status === 'approved' && <button onClick={markReunited} className="btn-primary"><PartyPopper className="h-4 w-4" />Mark as reunited</button>}
            {mine && r.status === 'reunited' && lost && <Link to={`/stories?new=${id}`} className="btn-primary">Share your story</Link>}
          </div>
        </div>
      </div>

      <div className="mt-10 grid gap-8 lg:grid-cols-2">
        {!mine && r.status === 'approved' && (
          <form onSubmit={send} className="card space-y-3">
            <h2 className="flex items-center gap-2 text-xl font-extrabold"><MessageCircle className="text-nova" />Contact securely</h2>
            <p className="text-sm text-cocoa-soft">Your message is delivered through PetNova. Phone numbers are never shown publicly.</p>
            {user ? <>
              <textarea required rows={3} className="input" placeholder="Describe what you know…" value={msg} onChange={(e) => setMsg(e.target.value)} />
              <button className="btn-primary">Send message</button>
            </> : <Link to="/login" state={{ from: `/pets/${kind}/${id}` }} className="btn-primary">Sign in to contact</Link>}
            {info && <p className="text-sm">{info}</p>}
          </form>
        )}
        {r.lat != null && <div><h2 className="mb-3 text-xl font-extrabold">Approximate location</h2>
          <PetMap center={[r.lat, r.lng]} height={300} items={[{ id, kind: lost ? 'lost' : 'found', lat: r.lat, lng: r.lng, title }, ...sightings.map((s) => ({ id: s.id, kind: 'sighting', lat: s.lat, lng: s.lng, title: 'Sighting', photo: s.photo }))]} /></div>}
      </div>

      {lost && (
        <div className="mt-10">
          <h2 className="mb-4 text-2xl font-extrabold">Sightings ({sightings.length})</h2>
          {sightings.length === 0 ? <Empty>No sightings yet.</Empty> : <div className="grid gap-4 md:grid-cols-3">{sightings.map((s) => (
            <div key={s.id} className="card !p-4">{s.photo && <img src={s.photo} alt="" className="mb-2 h-32 w-full rounded-2xl object-cover" />}<p className="text-sm font-bold">{fmtDate(s.seen_at)}</p><p className="text-sm text-cocoa-soft">{s.description}</p></div>))}</div>}
        </div>
      )}
    </div>
  );
}
