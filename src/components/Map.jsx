import { MapContainer, TileLayer, Marker, Popup, Circle, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Link } from 'react-router-dom';
import { BENGALURU } from '../lib/util';

const icon = (color) =>
  L.divIcon({
    className: '',
    html: `<div style="background:${color};width:26px;height:26px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.35)"></div>`,
    iconSize: [26, 26], iconAnchor: [13, 26],
  });
const COLORS = { lost: '#DC2626', found: '#16A34A', sighting: '#2563EB', rescue: '#9333EA', pick: '#F97316' };

function Picker({ onPick }) {
  useMapEvents({ click: (e) => onPick([e.latlng.lat, e.latlng.lng]) });
  return null;
}

/** Click-to-select map used in report forms. Tell users to pick a public landmark, never a home. */
export function MapPicker({ value, onChange, height = 280 }) {
  return (
    <div>
      <MapContainer center={value || BENGALURU} zoom={12} style={{ height }} scrollWheelZoom={false}>
        <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <Picker onPick={onChange} />
        {value && <Marker position={value} icon={icon(COLORS.pick)} />}
      </MapContainer>
      <p className="mt-2 text-xs text-cocoa-soft">Tap the map to set the location. Choose a street corner or landmark, not a private home. Coordinates are rounded to about 100 m.</p>
    </div>
  );
}

/** items: [{ id, kind, lat, lng, title, photo, to }] */
export function PetMap({ items, center, radiusKm, height = 460 }) {
  const c = center || BENGALURU;
  return (
    <MapContainer center={c} zoom={12} style={{ height }} scrollWheelZoom>
      <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      {radiusKm && center && <Circle center={center} radius={radiusKm * 1000} pathOptions={{ color: '#F97316' }} />}
      {items.filter((i) => i.lat != null).map((i) => (
        <Marker key={`${i.kind}-${i.id}`} position={[i.lat, i.lng]} icon={icon(COLORS[i.kind] || COLORS.pick)}>
          <Popup>
            <div className="w-40">
              {i.photo && <img src={i.photo} alt="" className="mb-2 h-24 w-full rounded-xl object-cover" />}
              <p className="font-bold capitalize">{i.kind}: {i.title}</p>
              {i.to && <Link to={i.to} className="text-nova">View details</Link>}
            </div>
          </Popup>
        </Marker>
      ))}
    </MapContainer>
  );
}
