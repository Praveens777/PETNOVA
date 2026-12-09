import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { LayoutGrid, List, Map as MapIcon, Crosshair, IdCard } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { PetCard, Empty, Spinner } from '../components/Common';
import { PetMap } from '../components/Map';
import { haversine, getPosition, SPECIES } from '../lib/util';

const LOST_PUBLIC_COLUMNS = 'id,report_code,pet_id,pet_name,species,breed,age,gender,color,marks,collar,last_seen,city,locality,landmark,lat,lng,photos,status,is_demo,created_at';
const FOUND_PUBLIC_COLUMNS = 'id,report_code,species,breed,age,gender,color,marks,collar,condition,has_pet,found_at,city,locality,landmark,lat,lng,photos,status,is_demo,created_at';

export default function Pets() {
  const [sp, setSp] = useSearchParams();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState('grid');
  const [origin, setOrigin] = useState(null);
  const nav = useNavigate();
  const [lic, setLic] = useState('');
  const [licMsg, setLicMsg] = useState('');
  async function lookupLicense(e) {
    e.preventDefault(); setLicMsg('');
    const { data } = await supabase.rpc('license_lookup', { l: lic });
    if (data) nav(`/q/${data}`); else setLicMsg('No active pet with that license number.');
  }
  const f = { kind: sp.get('kind') || 'all', species: sp.get('species') || '', breed: sp.get('breed') || '', color: sp.get('color') || '', city: sp.get('city') || '', locality: sp.get('locality') || '', since: sp.get('since') || '', radius: sp.get('radius') || '' };
  const set = (k, v) => { const n = new URLSearchParams(sp); v ? n.set(k, v) : n.delete(k); setSp(n, { replace: true }); };

  useEffect(() => {
    (async () => {
      setLoading(true);
      const [l, fo] = await Promise.all([
        supabase.from('lost_reports').select(LOST_PUBLIC_COLUMNS).in('status', ['approved', 'reunited']).order('created_at', { ascending: false }).limit(500),
        supabase.from('found_reports').select(FOUND_PUBLIC_COLUMNS).in('status', ['approved', 'reunited']).order('created_at', { ascending: false }).limit(500),
      ]);
      setRows([...(l.data || []).map((r) => ({ ...r, kind: 'lost', date: r.last_seen })), ...(fo.data || []).map((r) => ({ ...r, kind: 'found', date: r.found_at }))]);
      setLoading(false);
    })();
  }, []);

  const results = useMemo(() => {
    const has = (a, b) => !b || (a || '').toLowerCase().includes(b.toLowerCase());
    return rows
      .map((r) => ({ ...r, distance: origin && r.lat != null ? haversine(origin[0], origin[1], r.lat, r.lng) : null }))
      .filter((r) => {
        if (f.kind === 'reunited' ? r.status !== 'reunited' : f.kind !== 'all' && r.kind !== f.kind) return false;
        if (f.species && r.species !== f.species) return false;
        if (!has(r.breed, f.breed) || !has(r.color, f.color) || !has(r.city, f.city) || !has(r.locality, f.locality)) return false;
        if (f.since && new Date(r.date) < new Date(f.since)) return false;
        if (f.radius && origin && (r.distance == null || r.distance > Number(f.radius))) return false;
        return true;
      })
      .sort((a, b) => (origin && a.distance != null && b.distance != null ? a.distance - b.distance : new Date(b.date) - new Date(a.date)));
  }, [rows, f.kind, f.species, f.breed, f.color, f.city, f.locality, f.since, f.radius, origin]);

  async function locate() {
    try { setOrigin(await getPosition()); if (!f.radius) set('radius', '5'); } catch { alert('Location permission is needed for distance search.'); }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-4xl font-extrabold">Find a Pet</h1>
        <Link to="/registered-pets" className="btn-ghost">Browse registered pets</Link>
      </div>
      <form onSubmit={lookupLicense} className="card mt-6 flex flex-wrap items-center gap-3">
        <IdCard className="h-6 w-6 text-nova" />
        <input className="input min-w-0 flex-1" placeholder="Found a tagged pet? Enter its license, e.g. D-LABRADOR-7K3M9Q" value={lic} onChange={(e) => setLic(e.target.value)} required />
        <button className="btn-primary !py-3">Look up</button>
        {licMsg && <p className="w-full text-sm text-red-600">{licMsg}</p>}
      </form>
      <div className="card mt-4 grid gap-3 md:grid-cols-4">
        <select className="input" value={f.kind} onChange={(e) => set('kind', e.target.value === 'all' ? '' : e.target.value)}>
          <option value="all">Lost, found and reunited</option><option value="lost">Lost</option><option value="found">Found</option><option value="reunited">Reunited</option>
        </select>
        <select className="input" value={f.species} onChange={(e) => set('species', e.target.value)}>
          <option value="">All animals</option>{SPECIES.map((s) => <option key={s}>{s}</option>)}
        </select>
        <input className="input" placeholder="Breed" value={f.breed} onChange={(e) => set('breed', e.target.value)} />
        <input className="input" placeholder="Colour" value={f.color} onChange={(e) => set('color', e.target.value)} />
        <input className="input" placeholder="City" value={f.city} onChange={(e) => set('city', e.target.value)} />
        <input className="input" placeholder="Locality" value={f.locality} onChange={(e) => set('locality', e.target.value)} />
        <input type="date" className="input" title="Reported since" value={f.since} onChange={(e) => set('since', e.target.value)} />
        <div className="flex gap-2">
          <select className="input" value={f.radius} onChange={(e) => (e.target.value && !origin ? locate() : null, set('radius', e.target.value))}>
            <option value="">Any distance</option>{[1, 5, 10, 25].map((d) => <option key={d} value={d}>Within {d} km</option>)}
          </select>
          <button className="btn-ghost !px-3" onClick={locate} aria-label="Use my location"><Crosshair className="h-5 w-5" /></button>
        </div>
      </div>

      <div className="my-6 flex items-center justify-between">
        <p className="font-bold">{results.length} result{results.length !== 1 && 's'}</p>
        <div className="flex gap-1 rounded-full bg-white p-1 shadow-card">
          {[['grid', LayoutGrid], ['list', List], ['map', MapIcon]].map(([v, Icon]) => (
            <button key={v} onClick={() => setView(v)} aria-label={`${v} view`} className={`rounded-full p-2 ${view === v ? 'bg-nova text-white' : ''}`}><Icon className="h-5 w-5" /></button>
          ))}
        </div>
      </div>

      {loading ? <Spinner /> : results.length === 0 ? <Empty>No pets match these filters. Try widening your search.</Empty> :
        view === 'map' ? (
          <PetMap center={origin} radiusKm={Number(f.radius) || null} items={results.map((r) => ({ id: r.id, kind: r.status === 'reunited' ? 'found' : r.kind, lat: r.lat, lng: r.lng, title: r.pet_name || r.breed || r.species, photo: r.photos?.[0], to: `/pets/${r.kind}/${r.id}` }))} />
        ) : (
          <div className={view === 'grid' ? 'grid gap-6 md:grid-cols-2 lg:grid-cols-3' : 'space-y-4'}>
            {results.map((r) => <PetCard key={`${r.kind}-${r.id}`} kind={r.kind} r={r} distance={r.distance} layout={view} />)}
          </div>
        )}
    </div>
  );
}
