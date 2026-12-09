import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { Field, PhotoInput } from '../components/Common';
import { MapPicker } from '../components/Map';
import { uploadPhotos } from '../lib/util';

const nowLocal = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export default function Sighting() {
  const { lostId } = useParams();
  const { user } = useAuth();
  const nav = useNavigate();
  const [lostOptions, setLostOptions] = useState([]);
  const [link, setLink] = useState(lostId || '');
  const [files, setFiles] = useState([]);
  const [pos, setPos] = useState(null);
  const [f, setF] = useState({ when: nowLocal(), description: '', extra: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { supabase.from('lost_reports').select('id,pet_name,species,locality,report_code,status,created_at').eq('status', 'approved').order('created_at', { ascending: false }).limit(100).then(({ data }) => setLostOptions(data || [])); }, []);

  async function submit(e) {
    e.preventDefault(); setErr('');
    if (!pos) return setErr('Please mark where you saw the animal.');
    setBusy(true);
    try {
      const [photo] = files.length ? await uploadPhotos(files.slice(0, 1), user.id, 'sightings') : [null];
      const { error } = await supabase.from('sightings').insert({ lost_report_id: link || null, reporter_id: user.id, photo, lat: pos[0], lng: pos[1], seen_at: new Date(f.when).toISOString(), description: f.description, extra: f.extra });
      if (error) throw error;
      nav(link ? `/pets/lost/${link}` : '/pets');
    } catch (x) { setErr(x.message); setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl space-y-5 px-4 py-12">
      <h1 className="text-4xl font-extrabold">Report a Sighting</h1>
      <p className="text-cocoa-soft">Spotted a pet that looks lost? Do not chase it. Share where you saw it and the owner is notified immediately.</p>
      <div className="card space-y-4">
        <Field label="Link to a missing-pet report (optional)"><select className="input" value={link} onChange={(e) => setLink(e.target.value)}><option value="">Not sure / unlisted</option>{lostOptions.map((o) => <option key={o.id} value={o.id}>{o.report_code} · {o.pet_name || o.species} · {o.locality}</option>)}</select></Field>
        <Field label="Date and time seen"><input type="datetime-local" className="input" max={nowLocal()} value={f.when} onChange={(e) => setF({ ...f, when: e.target.value })} /></Field>
        <MapPicker value={pos} onChange={setPos} />
        <PhotoInput files={files} setFiles={setFiles} max={1} />
        <Field label="What did you see?"><textarea required rows={3} className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Field label="Additional information"><input className="input" value={f.extra} onChange={(e) => setF({ ...f, extra: e.target.value })} placeholder="Direction of travel, behaviour, who else saw it…" /></Field>
      </div>
      {err && <p className="rounded-2xl bg-red-100 p-3 text-sm text-red-700">{err}</p>}
      <button className="btn-primary w-full" disabled={busy}>{busy ? 'Submitting…' : 'Submit sighting'}</button>
    </form>
  );
}
