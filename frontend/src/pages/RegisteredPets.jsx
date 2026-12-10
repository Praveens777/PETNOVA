import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { Empty, Spinner } from '../components/Common';
import { placeholderImg } from '../lib/util';

const PAGE_SIZE = 50;

export default function RegisteredPets() {
  const [rows, setRows] = useState([]);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const { data, error: requestError } = await supabase.rpc('public_pet_directory', { p_limit: PAGE_SIZE, p_offset: offset });
        if (!active) return;
        if (requestError) throw requestError;
        setRows((current) => offset ? [...current, ...(data || [])] : (data || []));
        setHasMore((data || []).length === PAGE_SIZE);
        setError('');
      } catch (requestError) {
        if (active) setError(requestError.message || 'Could not load the public pet directory.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [offset]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter((pet) => [pet.name, pet.species, pet.breed, pet.color, pet.age, pet.gender, pet.license_no]
      .some((value) => (value || '').toLowerCase().includes(term)));
  }, [rows, search]);
  const verified = visible.filter((pet) => pet.ai_verified);
  const unverified = visible.filter((pet) => !pet.ai_verified);

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl font-extrabold">Registered Pets</h1>
          <p className="mt-2 text-sm text-cocoa-soft">Verified and not-yet-verified pets appear in separate columns. Unverified listings are owner-submitted and have not passed the AI photo check. Owner details, microchips, and precise location are never shown.</p>
        </div>
        <Link to="/pets" className="btn-ghost">Browse lost and found reports</Link>
      </div>
      <input className="input mt-6 max-w-xl" placeholder="Search name, animal, breed, or license" value={search} onChange={(e) => setSearch(e.target.value)} />
      {error && <p role="alert" className="mt-4 rounded-2xl bg-red-100 p-3 text-sm text-red-700">{error}</p>}
      {loading && rows.length === 0 ? <Spinner /> : visible.length === 0 ? <Empty>No registered pets found.</Empty> : (
        <div className="mt-6 grid items-start gap-8 lg:grid-cols-2">
          <DirectoryColumn title={`AI photo-checked (${verified.length})`} pets={verified} verified />
          <DirectoryColumn title={`Not yet AI photo-checked (${unverified.length})`} pets={unverified} />
        </div>
      )}
      {loading && rows.length > 0 && <p className="py-6 text-center text-sm text-cocoa-soft">Loading more pets…</p>}
      {!loading && hasMore && <div className="mt-8 text-center"><button className="btn-ghost" onClick={() => setOffset((value) => value + PAGE_SIZE)}>Load more</button></div>}
    </div>
  );
}

function DirectoryColumn({ title, pets, verified = false }) {
  return (
    <section>
      <h2 className="mb-3 text-2xl font-extrabold">{title}</h2>
      <p className="mb-4 text-sm text-cocoa-soft">
        {verified
          ? 'Photos passed the pet/species check. This does not verify identity or ownership.'
          : 'These details and photos are owner-submitted and have not passed the pet/species check.'}
      </p>
      {pets.length === 0 ? <Empty>No pets in this section.</Empty> : (
        <div className="grid gap-5">
          {pets.map((pet) => (
            <article key={pet.id} className="card overflow-hidden !p-0">
              <img src={pet.photo_url || placeholderImg} alt={pet.name} className="h-56 w-full object-cover" loading="lazy" />
              <div className="space-y-2 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xl font-extrabold">{pet.name}</h3>
                  <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-bold ${verified ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`}>
                    {verified && <CircleCheck className="h-5 w-5" aria-hidden="true" />}
                    {verified ? `AI identified: ${pet.species}` : 'Not AI-checked'}
                  </span>
                </div>
                <p className="text-sm text-cocoa-soft">{[pet.species, pet.breed, pet.color].filter(Boolean).join(' · ')}</p>
                {(pet.age || pet.gender) && <p className="text-sm text-cocoa-soft">{[pet.age, pet.gender].filter(Boolean).join(' · ')}</p>}
                {pet.license_no && <p className="font-mono text-xs font-bold text-cocoa-soft">License {pet.license_no}</p>}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
