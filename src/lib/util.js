import { supabase } from './supabase';

export const BENGALURU = [12.9716, 77.5946];
export const SPECIES = ['Dog', 'Cat', 'Bird', 'Other'];

export function haversine(lat1, lng1, lat2, lng2) {
  const r = (d) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

export const getPosition = () =>
  new Promise((res, rej) =>
    navigator.geolocation ? navigator.geolocation.getCurrentPosition((p) => res([p.coords.latitude, p.coords.longitude]), rej, { timeout: 8000 }) : rej(new Error('Geolocation unavailable')));

export const fmtDate = (d) => (d ? new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '');
export const fmtDay = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : '');

/** Upload files to the pet-photos bucket under <uid>/<folder>/ and return public URLs. */
export async function uploadPhotos(files, uid, folder = 'reports') {
  const urls = [];
  for (const f of files) {
    const ext = (f.name.split('.').pop() || 'jpg').toLowerCase();
    const path = `${uid}/${folder}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from('pet-photos').upload(path, f, { contentType: f.type });
    if (error) throw error;
    urls.push(supabase.storage.from('pet-photos').getPublicUrl(path).data.publicUrl);
  }
  return urls;
}

export const reportUrl = (kind, id) => `${window.location.origin}/pets/${kind}/${id}`;
export const whatsappLink = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;
export const placeholderImg = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#F6E9D2"/><text x="200" y="165" font-size="64" text-anchor="middle">🐾</text></svg>');
