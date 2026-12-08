import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { Field, Spinner } from '../components/Common';
import { getPosition, placeholderImg } from '../lib/util';

/** Public page opened when someone scans a pet's QR tag. Shows only privacy-safe fields. */
export default function QrPublic() {
  const { code } = useParams();
  const [pet, setPet] = useState(null);
  const [pos, setPos] = useState(null);
  const [f, setF] = useState({ name: '', phone: '', note: '' });
  const [status, setStatus] = useState('');

  useEffect(() => { supabase.rpc('qr_lookup', { c: code }).then(({ data }) => setPet(data?.[0] || false)); }, [code]);
  if (pet === null) return <Spinner />;
  if (pet === false) return <div className="py-24 text-center text-xl">This tag is not active or does not exist.</div>;

  const locate = () => getPosition().then(setPos).catch(() => setStatus('Could not get your location. You can still send the report.'));
  async function submit(e) {
    e.preventDefault();
    const { error } = await supabase.rpc('qr_report_found', { c: code, flat: pos?.[0] ?? null, flng: pos?.[1] ?? null, fnote: f.note, fname: f.name, fphone: f.phone });
    setStatus(error ? error.message : `Thank you! ${pet.owner_first_name} has been notified with your message and number.`);
  }

  return (
    <div className="mx-auto max-w-lg space-y-5 px-4 py-10">
      <div className="card overflow-hidden !p-0 text-center">
        <img src={pet.photo_url || placeholderImg} alt={pet.name} className="h-64 w-full object-cover" />
        <div className="space-y-1 p-6">
          <span className="badge bg-nova/15 text-nova-dark">PetNova ID tag</span>
          {pet.license_no && <p className="font-mono text-sm font-bold tracking-wide text-cocoa-soft">License {pet.license_no}</p>}
          <h1 className="text-4xl font-extrabold">Hi, I&apos;m {pet.name}</h1>
          <p className="text-cocoa-soft">{[pet.species, pet.breed, pet.color].filter(Boolean).join(' · ')}</p>
          {pet.marks && <p className="text-sm">Marks: {pet.marks}</p>}
          <p className="pt-2 text-sm">If I look lost, please help me get home to {pet.owner_first_name}. 🐾</p>
        </div>
      </div>
      <form onSubmit={submit} className="card space-y-4">
        <h2 className="text-xl font-extrabold">I found {pet.name}</h2>
        <p className="text-sm text-cocoa-soft">The owner&apos;s details stay private. Your message and number go only to the owner.</p>
        <button type="button" onClick={locate} className="btn-ghost"><MapPin className="h-4 w-4" />{pos ? 'Location captured ✓' : 'Share my location'}</button>
        <Field label="Your name"><input required className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Your phone"><input required className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Message"><textarea rows={3} className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Where is the pet now? Is it safe with you?" /></Field>
        <button className="btn-primary w-full">Notify the owner</button>
        {status && <p className="rounded-2xl bg-sand p-3 text-sm">{status}</p>}
      </form>
    </div>
  );
}
