import { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { Field, PhotoInput, Spinner, Empty } from '../components/Common';
import { fmtDay, placeholderImg, uploadPhotos } from '../lib/util';

export default function Stories() {
  const [sp] = useSearchParams();
  const { user } = useAuth();
  const [stories, setStories] = useState(null);
  const [mine, setMine] = useState([]);

  useEffect(() => {
    supabase.from('reunion_stories').select('*').eq('status', 'approved').order('reunited_on', { ascending: false }).then(({ data }) => setStories(data || []));
    if (user) supabase.from('lost_reports').select('*').eq('owner_id', user.id).eq('status', 'reunited').then(({ data }) => setMine(data || []));
  }, [user]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <h1 className="text-4xl font-extrabold">Success Stories</h1>
      <p className="mt-2 text-cocoa-soft">Real reunions from the PetNova community.</p>
      {user && mine.length > 0 && <StoryForm mine={mine} preset={sp.get('new')} user={user} />}
      {!user && <p className="mt-4 text-sm"><Link to="/login" className="font-bold text-nova">Sign in</Link> to share your own reunion story.</p>}
      <div className="mt-8">
        {!stories ? <Spinner /> : stories.length === 0 ? <Empty>No approved stories yet. Mark a lost report as reunited to share yours.</Empty> : (
          <div className="grid gap-6 md:grid-cols-3">{stories.map((s) => (
            <article key={s.id} className="card !p-0 overflow-hidden">
              <img src={s.photo || placeholderImg} alt={s.pet_name} className="h-52 w-full object-cover" />
              <div className="space-y-2 p-5">
                <div className="flex items-center gap-2"><span className="badge bg-amber-100 text-amber-700">Reunited</span>{s.is_demo && <span className="badge bg-sand">Demo</span>}</div>
                <h2 className="text-xl font-extrabold">{s.pet_name}</h2>
                <p className="text-sm text-cocoa-soft">{s.story}</p>
                <p className="text-xs font-bold">{fmtDay(s.reunited_on)} · {s.city}</p>
              </div>
            </article>))}
          </div>
        )}
      </div>
    </div>
  );
}

function StoryForm({ mine, preset, user }) {
  const [sel, setSel] = useState(preset || mine[0].id);
  const [story, setStory] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [files, setFiles] = useState([]);
  const [msg, setMsg] = useState('');
  async function submit(e) {
    e.preventDefault();
    const r = mine.find((m) => m.id === sel);
    const [photo] = files.length ? await uploadPhotos(files.slice(0, 1), user.id, 'stories') : [r.photos?.[0] || null];
    const { error } = await supabase.from('reunion_stories').insert({ owner_id: user.id, lost_report_id: r.id, pet_name: r.pet_name || r.species, species: r.species, story, photo, city: r.city, reunited_on: date, status: 'pending' });
    setMsg(error ? error.message : 'Thank you! Your story will appear after a quick admin review.'); if (!error) setStory('');
  }
  return (
    <form onSubmit={submit} className="card mt-6 space-y-4">
      <h2 className="text-xl font-extrabold">Share your reunion story</h2>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Which pet?"><select className="input" value={sel} onChange={(e) => setSel(e.target.value)}>{mine.map((m) => <option key={m.id} value={m.id}>{m.pet_name || m.species} ({m.report_code})</option>)}</select></Field>
        <Field label="Reunion date"><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      <Field label="Your story"><textarea required rows={4} className="input" value={story} onChange={(e) => setStory(e.target.value)} /></Field>
      <PhotoInput files={files} setFiles={setFiles} max={1} />
      {msg && <p className="rounded-2xl bg-sand p-3 text-sm">{msg}</p>}
      <button className="btn-primary">Submit story</button>
    </form>
  );
}
