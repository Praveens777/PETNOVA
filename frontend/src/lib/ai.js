// Client-side CLIP visual embeddings & pet verification for Supabase-only operation
// (with optional VITE_AI_URL server override if configured).
import { supabase } from './supabase';

const AI_URL = (import.meta.env.VITE_AI_URL || '').replace(/\/$/, '');
const MODEL = 'Xenova/clip-vit-base-patch32';

export const aiMode = AI_URL ? 'server' : 'browser';
export const toVector = (arr) => `[${arr.join(',')}]`;

const ANIMALS = {
  'a dog': 'Dog', 'a puppy': 'Dog', 'a cat': 'Cat', 'a kitten': 'Cat', 'a bird': 'Bird', 'a parrot': 'Bird', 'a pigeon': 'Bird',
  'a cow': 'Cow', 'a calf': 'Cow', 'a buffalo': 'Cow', 'a goat': 'Goat', 'a horse': 'Horse', 'a rabbit': 'Rabbit', 'a sheep': 'Sheep',
  'a pig': 'Pig', 'a hamster': 'Other', 'a guinea pig': 'Other', 'a tortoise': 'Other',
};
const NOT_PETS = [
  'a person', 'a human face', 'a selfie', 'a car', 'a motorcycle', 'a building', 'a landscape', 'a plate of food',
  'a document with text', 'a screenshot', 'a cartoon drawing', 'a toy', 'a plant', 'a piece of furniture', 'a logo',
  'a wild animal in a forest', 'an empty background',
];
const PET_THRESHOLD = 0.6;

function embeddingModelFor(result) {
  if (result?.embedding_model) return result.embedding_model;
  const model = String(result?.model || 'unknown').split('/').pop().toLowerCase();
  return model.includes('clip-vit-base-patch') ? model : `legacy:${model}`;
}

// ---------- optional server ----------
async function analyzeServer(files) {
  const { data } = await supabase.auth.getSession();
  const fd = new FormData();
  files.forEach((f) => fd.append('files', f, f.name));
  const res = await fetch(`${AI_URL}/analyze`, {
    method: 'POST',
    body: fd,
    headers: data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {},
  });
  if (!res.ok) {
    const detail = (await res.json().catch(() => ({}))).detail;
    const err = new Error(detail || `AI service error (${res.status})`);
    err.fatal = res.status === 401 || res.status === 403 || res.status === 400 || res.status === 413;
    throw err;
  }
  const result = await res.json();
  return { ...result, embedding_model: embeddingModelFor(result) };
}

// ---------- browser CLIP ----------
let classifierP;
let embedderP;
const tf = () => import('@xenova/transformers').then((m) => { m.env.allowLocalModels = false; return m; });

const getClassifier = () => (classifierP ||= tf().then((m) => m.pipeline('zero-shot-image-classification', MODEL)));
const getEmbedder = () => (embedderP ||= tf().then(async (m) => ({
  m,
  processor: await m.AutoProcessor.from_pretrained(MODEL),
  model: await m.CLIPVisionModelWithProjection.from_pretrained(MODEL),
})));

const unit = (v) => { const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1; return v.map((x) => x / n); };

async function analyzeBrowser(files) {
  const classifier = await getClassifier();
  const { m, processor, model } = await getEmbedder();
  const labels = [...Object.keys(ANIMALS), ...NOT_PETS];
  const photos = [];
  const embeddings = [];
  for (const f of files) {
    const url = URL.createObjectURL(f);
    try {
      const out = await classifier(url, labels, { hypothesis_template: 'a photo of {}.' });
      const species = {};
      let pet = 0;
      for (const { label, score } of out) {
        if (ANIMALS[label]) {
          pet += score;
          species[ANIMALS[label]] = (species[ANIMALS[label]] || 0) + score;
        }
      }
      const best = Object.entries(species).sort((a, b) => b[1] - a[1])[0];
      const is_pet = pet >= PET_THRESHOLD;
      photos.push({ is_pet, pet_probability: pet, detected_species: is_pet && best ? best[0] : null });
      if (is_pet) {
        const { image_embeds } = await model(await processor(await m.RawImage.read(url)));
        embeddings.push(unit(Array.from(image_embeds.data)));
      }
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  let embedding = null;
  if (embeddings.length) {
    embedding = unit(embeddings[0].map((_, i) => embeddings.reduce((s, e) => s + e[i], 0) / embeddings.length));
  }
  return { model: MODEL, embedding_model: 'clip-vit-base-patch32', photos, embedding };
}

/** Analyse 1-5 already-compressed photos. Throws if AI cannot run or fails. */
export async function analyzePhotos(files, forceBrowser = false) {
  if (AI_URL && !forceBrowser) {
    try { return await analyzeServer(files); } catch (e) { if (e.fatal) throw e; }
  }
  try {
    return await analyzeBrowser(files);
  } catch (e) {
    console.error(e);
    const detail = e instanceof Error ? e.message : String(e);
    throw new Error(`AI photo verification failed: ${detail}.`);
  }
}

/** Throws a friendly error unless every photo shows a pet that fits the selected animal type. */
export function assertPets(result, selectedSpecies) {
  const bad = result.photos.findIndex((p) => !p.is_pet);
  if (bad !== -1) {
    const err = new Error(`Photo ${bad + 1} does not appear to show a pet. Please upload or capture clear photos of the animal.`);
    err.validation = true;
    throw err;
  }
  if (!result.embedding) {
    const err = new Error('No usable pet photo was found.');
    err.validation = true;
    throw err;
  }
  const tally = {};
  result.photos.forEach((p) => { if (p.detected_species) tally[p.detected_species] = (tally[p.detected_species] || 0) + 1; });
  const detected = Object.entries(tally).sort((a, b) => b[1] - a[1])[0]?.[0];
  if (detected && detected !== 'Other' && selectedSpecies && selectedSpecies !== 'Other' && detected !== selectedSpecies) {
    const err = new Error(`Your photo looks like a ${detected.toLowerCase()}, but you selected ${selectedSpecies.toLowerCase()}. Please correct the animal type or use a clearer photo.`);
    err.validation = true;
    throw err;
  }
  return detected;
}

/**
 * Best-effort pet check + embedding: rejects clearly invalid non-pet photos when CLIP runs,
 * but never blocks Supabase submission if the browser CLIP model cannot download offline.
 */
export async function tryAnalyzePets(files, selectedSpecies) {
  try {
    const res = await analyzePhotos(files);
    assertPets(res, selectedSpecies);
    return res;
  } catch (e) {
    if (e?.validation || e?.fatal) throw e;
    console.warn('Skipping optional browser AI verification/embedding:', e);
    return { model: MODEL, embedding_model: 'clip-vit-base-patch32', photos: [], embedding: null, skipped: true };
  }
}

/** Compute a visual embedding for matching (used by Match page). */
export async function getPhotoEmbedding(files) {
  if (AI_URL) {
    try { return await analyzeServer(files); } catch (e) { if (e.fatal) throw e; }
  }
  const { m, processor, model } = await getEmbedder();
  const embeddings = [];
  for (const f of files) {
    const url = URL.createObjectURL(f);
    try {
      const { image_embeds } = await model(await processor(await m.RawImage.read(url)));
      embeddings.push(unit(Array.from(image_embeds.data)));
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (!embeddings.length) throw new Error('No usable photo was provided.');
  const embedding = unit(embeddings[0].map((_, i) => embeddings.reduce((s, e) => s + e[i], 0) / embeddings.length));
  return { model: MODEL, embedding_model: 'clip-vit-base-patch32', embedding };
}

/** Best-effort embedding generation that never blocks or hangs report submission if AI is slow/unavailable. */
export async function tryGetPhotoEmbedding(files, timeoutMs = 8000) {
  if (!files?.length) return null;
  try {
    const job = getPhotoEmbedding(files);
    if (!timeoutMs) return await job;
    return await Promise.race([
      job,
      new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
  } catch (e) {
    console.warn('Skipping optional AI embedding:', e);
    return null;
  }
}

/** Generate a single 512-d CLIP image embedding (for multi-angle reference photo indexing). */
export async function embedSingleImage(file) {
  const res = await analyzePhotos([file]);
  return res?.embedding || null;
}

const isMigrationError = (err) => /does not exist|schema cache|could not find the (function|table)/i.test(String(err?.message || err));

const visualCategory = (sim) =>
  sim >= 0.80 ? 'Very high visual similarity' : sim >= 0.65 ? 'High visual similarity'
    : sim >= 0.50 ? 'Potential match' : 'Below threshold';

const parseVector = (v) => {
  if (Array.isArray(v)) return v;
  if (typeof v !== 'string') return null;
  try { const a = JSON.parse(v); return Array.isArray(a) ? a : null; } catch { return null; }
};

const cosine = (a, b) => {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
};

async function identifyFromPublicTables(embedding, species) {
  const [photosRes, lostRes] = await Promise.all([
    supabase.from('pet_photos').select('pet_id,photo_url,embedding')
      .eq('is_public', true).eq('ai_accessible', true).not('embedding', 'is', null).limit(1000),
    supabase.from('lost_reports').select('id,pet_id,pet_name,species,breed,color,photos,locality,city,last_seen,status,report_code,embedding')
      .eq('status', 'approved').not('embedding', 'is', null).limit(1000),
  ]);
  const candidates = new Map();
  for (const row of photosRes.data || []) {
    const sim = cosine(embedding, parseVector(row.embedding));
    if (sim <= 0.5) continue;
    if (!candidates.has(row.pet_id) || sim > candidates.get(row.pet_id).similarity) {
      candidates.set(row.pet_id, { pet_id: row.pet_id, photo_url: row.photo_url, similarity: sim, source: 'registered_pet' });
    }
  }
  const postByPet = new Map();
  const petIds = [...candidates.keys()].filter((k) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k));
  if (petIds.length) {
    const { data } = await supabase.from('missing_pet_posts')
      .select('pet_id,pet_name,species,breed,city,missing_location,license_no,qr_code,photo_urls,status')
      .in('pet_id', petIds).limit(1000);
    for (const p of data || []) if (!postByPet.has(p.pet_id)) postByPet.set(p.pet_id, p);
  }
  for (const row of lostRes.data || []) {
    const sim = cosine(embedding, parseVector(row.embedding));
    if (sim <= 0.5) continue;
    if (row.pet_id && candidates.has(row.pet_id)) {
      const c = candidates.get(row.pet_id);
      if (sim > c.similarity) { c.similarity = sim; if (row.photos?.[0]) c.photo_url = row.photos[0]; }
      c.lost = row;
    } else if (row.pet_id) {
      candidates.set(row.pet_id, { pet_id: row.pet_id, photo_url: row.photos?.[0], similarity: sim, source: 'registered_pet', lost: row });
    } else {
      candidates.set(`lost:${row.id}`, {
        lost_report_id: row.id, report_code: row.report_code, pet_name: row.pet_name,
        species: row.species, breed: row.breed, color: row.color, photo_url: row.photos?.[0],
        similarity: sim, last_seen_location: row.locality, city: row.city,
        last_seen_at: row.last_seen, lost_status: row.status, source: 'lost_report',
      });
    }
  }
  return [...candidates.values()]
    .map((c) => {
      const meta = postByPet.get(c.pet_id) || {};
      const lost = c.lost || {};
      const matchSpecies = meta.species || lost.species || null;
      const sim = c.similarity;
      return {
        pet_id: c.pet_id || null,
        pet_name: meta.pet_name || lost.pet_name || null,
        species: matchSpecies,
        breed: meta.breed || lost.breed || null,
        color: lost.color || null,
        photo_url: c.photo_url || meta.photo_urls?.[0] || null,
        license_no: meta.license_no || null,
        qr_code: meta.qr_code || null,
        lost_report_id: lost.id || null,
        report_code: lost.report_code || null,
        lost_status: lost.status || null,
        last_seen_location: meta.missing_location || lost.locality || null,
        city: meta.city || lost.city || null,
        last_seen_at: lost.last_seen || null,
        similarity: Math.round(sim * 10000) / 10000,
        similarity_percent: Math.round(sim * 100),
        category: visualCategory(sim),
        source: c.source,
        requires_manual_review: true,
        _species: matchSpecies,
      };
    })
    .filter((m) => !species || !m._species || String(m._species).toLowerCase() === String(species).toLowerCase())
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, 10)
    .map(({ _species, ...rest }) => rest);
}

/** Identify a captured pet photo against public, privacy-safe registered pet profiles and lost reports. */
export async function identifyPet(file, speciesHint = null) {
  if (AI_URL) {
    try {
      const { data } = await supabase.auth.getSession();
      const fd = new FormData();
      fd.append('files', file, file.name || 'pet-capture.jpg');
      if (speciesHint) fd.append('species', speciesHint);
      const res = await fetch(`${AI_URL}/identify-pet`, {
        method: 'POST', body: fd,
        headers: data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {},
      });
      if (!res.ok) {
        const detail = (await res.json().catch(() => ({}))).detail;
        throw new Error(detail || `AI service error (${res.status})`);
      }
      const j = await res.json();
      if (j.candidates_available === false) throw new Error('Candidate index unavailable');
      return {
        provider: 'server',
        analysis: j.analysis || {},
        embedding: j.embedding || null,
        detected_species: j.detected_species || j.analysis?.detected_species || speciesHint || null,
        matches: (j.matches || []).filter((m) => m.similarity > 0.5).slice(0, 10),
        candidates_available: true,
        migrationAvailable: true,
        notice: j.notice,
      };
    } catch {
      // Fall through: guest-safe browser model + public candidate query.
    }
  }

  const analysis = await analyzePhotos([file], true);
  const detected = assertPets(analysis, null);
  const species = detected || speciesHint || null;
  const { data, error } = await supabase.rpc('identify_pet_candidates', {
    query_embedding: toVector(analysis.embedding),
    query_species: species,
    lim: 10,
    min_similarity: 0.5,
  });
  if (error) {
    if (!isMigrationError(error)) throw error;
    const matches = await identifyFromPublicTables(analysis.embedding, species);
    return {
      provider: 'browser',
      analysis: analysis.photos[0] || {},
      embedding: analysis.embedding,
      detected_species: species,
      matches,
      candidates_available: true,
      migrationAvailable: false,
      fallback: 'public_tables',
      notice: 'Visual similarity only. A match is not a confirmed identity.',
    };
  }
  return {
    provider: aiMode,
    analysis: analysis.photos[0] || {},
    embedding: analysis.embedding,
    detected_species: species,
    matches: (data || []).filter((m) => m.similarity > 0.5).slice(0, 10),
    candidates_available: true,
    migrationAvailable: true,
    notice: 'Visual similarity only. A match is not a confirmed identity.',
  };
}

/** Generates a privacy-safe missing-pet community post draft (Supabase-only smart template, or optional server Gemini if configured). */
export async function generateMissingPostAI({ pet, missingReport, qrIdentifyUrl, files = [] }) {
  const safePet = {
    license_no: pet.license_no || '',
    name: pet.name,
    species: pet.species,
    breed: pet.breed || 'Mixed / Unknown',
    age: pet.age || 'Unknown',
    gender: pet.gender || 'Unknown',
    color: pet.color || 'Unknown',
    marks: pet.marks || 'None specified',
    last_seen_location: missingReport.last_seen_location,
    city: missingReport.city,
    last_seen_at: missingReport.last_seen_at,
    description: missingReport.description || '',
    qr_identify_url: qrIdentifyUrl,
  };

  if (AI_URL) {
    try {
      const { data } = await supabase.auth.getSession();
      const fd = new FormData();
      fd.append('payload', JSON.stringify(safePet));
      files.slice(0, 4).forEach((f) => fd.append('files', f, f.name));
      const res = await fetch(`${AI_URL}/gemini/generate-missing-post`, {
        method: 'POST',
        body: fd,
        headers: data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {},
      });
      if (res.ok) return await res.json();
    } catch {
      // Fall back to local smart template below
    }
  }

  const sp = String(pet.species || 'Pet').replace(/[^a-zA-Z0-9]/g, '');
  const city = String(missingReport.city || 'Community').replace(/[^a-zA-Z0-9]/g, '');
  const nm = String(pet.name || 'Missing Pet');
  return {
    gemini_configured: false,
    ai_provider: 'smart_draft',
    title: `MISSING ${sp.toUpperCase()}: ${nm}${pet.license_no ? ` (${pet.license_no})` : ''}`,
    warning_banner: `URGENT MISSING PET ALERT – Last seen near ${missingReport.last_seen_location}, ${missingReport.city}. Do not chase; report sighting or scan the PetNova QR tag.`,
    caption: [
      `MISSING PET ALERT: Have you seen ${nm}?`,
      `${nm} is a ${[pet.age, pet.color, pet.breed, pet.species].filter(Boolean).join(' ')}${pet.license_no ? ` (Pet ID: ${pet.license_no})` : ''}.`,
      pet.marks ? `Distinctive markings: ${pet.marks}.` : null,
      `Last seen near ${missingReport.last_seen_location}, ${missingReport.city}.`,
      missingReport.description ? `Details: ${missingReport.description}` : null,
      `If spotted, tap "Found This Pet" or open the secure QR ID link: ${qrIdentifyUrl}`,
    ].filter(Boolean).join('\n\n'),
    hashtags: `#MissingPet #PetNova #Find${nm.replace(/[^a-zA-Z0-9]/g, '')} #Lost${sp} #${city}Pets`,
    visual_summary: `${[pet.color, pet.breed, pet.species].filter(Boolean).join(' ')}${pet.marks ? ` with ${pet.marks}` : ''}.`,
  };
}

/** Summarizes a found-pet photo using browser CLIP detection (or optional server Gemini if configured). */
export async function analyzeFoundPetAI({ file, notes = '', speciesHint = '', clipResult = null }) {
  if (AI_URL && file) {
    try {
      const { data } = await supabase.auth.getSession();
      const fd = new FormData();
      fd.append('file', file, file.name);
      fd.append('notes', notes);
      fd.append('species_hint', speciesHint);
      const res = await fetch(`${AI_URL}/gemini/analyze-found-pet`, {
        method: 'POST',
        body: fd,
        headers: data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {},
      });
      if (res.ok) return await res.json();
    } catch {
      // Fall back below
    }
  }
  const detected = clipResult?.photos?.[0]?.detected_species || speciesHint || 'Pet';
  const prob = clipResult?.photos?.[0]?.pet_probability;
  const hasEmbedding = Boolean(clipResult?.embedding);
  return {
    gemini_configured: false,
    ai_provider: 'clip_browser',
    species: detected,
    fur_color: '',
    distinctive_markings: notes || '',
    summary: hasEmbedding
      ? `Browser CLIP verified pet photo (${prob != null ? Math.round(prob * 100) + '% confidence' : 'checked'}) as ${detected}. Matches in Supabase are ranked by 512-d cosine similarity.`
      : `Saved found-pet report for ${detected}. Matches are linked by Pet ID/QR or species & location in Supabase.`,
  };
}
