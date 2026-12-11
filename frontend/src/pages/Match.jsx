import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles, Info } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { PhotoInput } from '../components/Common';
import { getPhotoEmbedding, toVector } from '../lib/ai';
import { SPECIES, compressImage, getPosition, placeholderImg, fmtDay } from '../lib/util';

const TONE = { 'High Potential Match': 'bg-green-100 text-green-700', 'Possible Match': 'bg-amber-100 text-amber-700', 'Low Similarity': 'bg-gray-100 text-gray-600' };

export default function Match() {
  const [files, setFiles] = useState([]);
  const [species, setSpecies] = useState('');
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');

  async function run(e) {
    e.preventDefault(); setErr(''); setResults(null);
    if (!files.length) return setErr('Please click a live camera photo or upload a photo of your pet.');
    try {
      setBusy('Preparing photo for visual matching…');
      const small = await compressImage(files[0]);
      const ai = await getPhotoEmbedding([small]);
      setBusy('Comparing with found-pet photos in Supabase…');
      let pos = [null, null];
      try { pos = await getPosition(); } catch { /* distance is optional */ }
      const { data, error } = await supabase.rpc('match_found', { q: toVector(ai.embedding), qlat: pos[0], qlng: pos[1], qspecies: species || null, lim: 12, q_model: ai.embedding_model || 'clip-vit-base-patch32' });
      if (error) throw error;
      setResults(data);
    } catch (x) { setErr(x.message); } finally { setBusy(''); }
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-12">
      <h1 className="flex items-center gap-3 text-4xl font-extrabold"><Sparkles className="text-nova" />AI Pet Matching</h1>
      <p className="mt-2 max-w-2xl text-cocoa-soft">Click a live photo or upload a clear photo of a missing pet to rank found-pet photos by visual similarity, adjusted for distance and how recently the pet was found.</p>
      <div className="mt-4 flex gap-3 rounded-3xl bg-sand p-4 text-sm"><Info className="h-5 w-5 shrink-0 text-nova" /><p><b>Suggestions only.</b> A high score means the photos look alike, not that the animal is yours. Always verify with identifying marks, microchip or a video call before meeting.</p></div>

      <form onSubmit={run} className="card mt-6 space-y-4">
        <div className="grid items-start gap-4 md:grid-cols-3">
          <div className="md:col-span-2">
            <PhotoInput files={files} setFiles={setFiles} max={1} required label="Photo of your pet" />
          </div>
          <div>
            <span className="label">Animal</span>
            <select className="input" value={species} onChange={(e) => setSpecies(e.target.value)}>
              <option value="">Detect automatically</option>
              {SPECIES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
        </div>
        <button className="btn-primary w-full" disabled={!!busy || !files.length}>{busy || 'Find matches'}</button>
      </form>
      {err && <p className="mt-4 rounded-2xl bg-red-100 p-3 text-sm text-red-700">{err}</p>}

      {results && (results.length === 0 ? <div className="card mt-8 text-center text-cocoa-soft">No found-pet photos are available to compare yet. Report your pet as lost and PetNova will alert you and the community.</div> : (
        <div className="mt-8 grid gap-5 md:grid-cols-2">
          {results.map((m) => (
            <Link key={m.id} to={`/pets/found/${m.id}`} className="card flex gap-4 !p-4 transition hover:-translate-y-1">
              <img src={m.photos?.[0] || placeholderImg} alt="" className="h-28 w-28 rounded-2xl object-cover" />
              <div className="space-y-1">
                <span className={`badge ${TONE[m.category]}`}>{m.category}</span>
                <p className="text-2xl font-extrabold">{Math.round(m.similarity * 100)}% <span className="text-sm font-normal text-cocoa-soft">visual similarity</span></p>
                <p className="text-sm">{[m.breed, m.color, m.species].filter(Boolean).join(' · ')}</p>
                <p className="text-xs text-cocoa-soft">{m.locality || m.city} · {fmtDay(m.found_at)}{m.distance_km != null && ` · ${m.distance_km.toFixed(1)} km away`}</p>
              </div>
            </Link>
          ))}
        </div>
      ))}
    </div>
  );
}
