// Pet photo checks run in the self-hosted AI service; report analysis can run in-browser.
import { supabase } from './supabase';

const AI_URL = (import.meta.env.VITE_AI_URL || '').replace(/\/$/, '');
const MODEL = 'Xenova/clip-vit-base-patch32';

export const aiMode = AI_URL ? 'self-hosted' : 'browser';
export const toVector = (arr) => `[${arr.join(',')}]`;

function embeddingModelFor(result) {
  if (result.embedding_model) return result.embedding_model;
  const model = String(result.model || 'unknown').split('/').pop().toLowerCase();
  return model.includes('clip-vit-base-patch') ? model : `legacy:${model}`;
}

const ANIMALS = {
  'a dog': 'Dog', 'a puppy': 'Dog', 'a cat': 'Cat', 'a kitten': 'Cat',
  'a bird': 'Bird', 'a parrot': 'Bird', 'a pigeon': 'Bird',
  'a cow': 'Cow', 'a calf': 'Cow', 'a buffalo': 'Cow', 'an ox': 'Cow',
  'a goat': 'Goat', 'a horse': 'Horse', 'a pony': 'Horse', 'a rabbit': 'Rabbit',
  'a sheep': 'Sheep', 'a lamb': 'Sheep', 'a pig': 'Pig', 'a piglet': 'Pig',
  'a hamster': 'Other', 'a guinea pig': 'Other', 'a tortoise': 'Other',
};
const NOT_PETS = ['a person', 'a human face', 'a selfie', 'a car', 'a motorcycle', 'a building', 'a landscape', 'a plate of food',
  'a document with text', 'a screenshot', 'a cartoon drawing', 'a toy', 'a plant', 'a piece of furniture', 'a logo', 'a wild animal in a forest', 'an empty background'];
const PET_THRESHOLD = 0.6;

// ---------- server ----------
async function analyzeServer(files) {
  const { data } = await supabase.auth.getSession();
  const fd = new FormData();
  files.forEach((f) => fd.append('files', f, f.name));
  const res = await fetch(`${AI_URL}/analyze`, {
    method: 'POST', body: fd,
    headers: data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {},
  });
  if (!res.ok) {
    const detail = (await res.json().catch(() => ({}))).detail;
    const err = new Error(detail || `AI service error (${res.status})`);
    err.fatal = res.status === 401 || res.status === 403 || res.status === 400 || res.status === 413;
    throw err;
  }
  const result = await res.json();
  result.embedding_model = embeddingModelFor(result);
  return result;
}

// ---------- browser ----------
let classifierP;
let embedderP;
const tf = () => import('@xenova/transformers').then((m) => { m.env.allowLocalModels = false; return m; });

const getClassifier = () => (classifierP ||= tf().then((m) => m.pipeline('zero-shot-image-classification', MODEL)));
const getEmbedder = () => (embedderP ||= tf().then(async (m) => ({
  m, processor: await m.AutoProcessor.from_pretrained(MODEL), model: await m.CLIPVisionModelWithProjection.from_pretrained(MODEL),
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
      for (const { label, score } of out) if (ANIMALS[label]) { pet += score; species[ANIMALS[label]] = (species[ANIMALS[label]] || 0) + score; }
      const best = Object.entries(species).sort((a, b) => b[1] - a[1])[0];
      const is_pet = pet >= PET_THRESHOLD;
      photos.push({ is_pet, pet_probability: pet, detected_species: is_pet && best ? best[0] : null });
      if (is_pet) {
        const { image_embeds } = await model(await processor(await m.RawImage.read(url)));
        embeddings.push(unit(Array.from(image_embeds.data)));
      }
    } finally { URL.revokeObjectURL(url); }
  }
  let embedding = null;
  if (embeddings.length) embedding = unit(embeddings[0].map((_, i) => embeddings.reduce((s, e) => s + e[i], 0) / embeddings.length));
  return { model: MODEL, embedding_model: 'clip-vit-base-patch32', photos, embedding };
}

/** Analyse 1-5 already-compressed photos. Never returns an unchecked result: failures throw. */
export async function analyzePhotos(files) {
  if (AI_URL) {
    try { return await analyzeServer(files); } catch (e) { if (e.fatal) throw e; /* network problem: fall back to the browser model */ }
  }
  try { return await analyzeBrowser(files); } catch (e) {
    console.error(e);
    const detail = e instanceof Error ? e.message : String(e);
    throw new Error(`AI photo verification failed: ${detail}. The first run downloads model files from huggingface.co; check that it is reachable and try again.`);
  }
}

async function petServiceRequest(path, body) {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!data.session) throw new Error('Sign in with a verified account to register or verify a pet.');
  if (!AI_URL) throw new Error('The self-hosted AI service is not configured. Start the PetNova AI service and set VITE_AI_URL.');

  let response;
  try {
    response = await fetch(`${AI_URL}${path}`, {
      method: 'POST',
      body,
      headers: { Authorization: `Bearer ${data.session.access_token}` },
    });
  } catch (error) {
    throw new Error(`Secure AI verification is unavailable. Registration is blocked until it is restored. ${error.message}`);
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.detail || `Secure AI verification failed (${response.status}).`);
  return result;
}

export async function registerPetWithAi(files, fields) {
  const body = new FormData();
  files.forEach((file) => body.append('files', file, file.name));
  Object.entries(fields).forEach(([key, value]) => body.append(key, value || ''));
  return petServiceRequest('/pets/register', body);
}

export async function verifyRegisteredPetWithAi(id, files = []) {
  const body = new FormData();
  files.forEach((file) => body.append('files', file, file.name));
  return petServiceRequest(`/pets/${encodeURIComponent(id)}/verify`, body);
}

/** Throws unless every photo shows a pet and the predominant detected animal fits the selected type. */
export function assertPets(result, selectedSpecies) {
  const bad = result.photos.findIndex((p) => !p.is_pet);
  if (bad !== -1) throw new Error(`Photo ${bad + 1} does not appear to show a pet. Please upload clear photos of the animal.`);
  if (!result.embedding) throw new Error('No usable pet photo was found.');
  const tally = {};
  result.photos.forEach((p) => { if (p.detected_species) tally[p.detected_species] = (tally[p.detected_species] || 0) + 1; });
  const detected = Object.entries(tally).sort((a, b) => b[1] - a[1])[0]?.[0];
  if (detected && detected !== 'Other' && selectedSpecies && selectedSpecies !== 'Other' && detected !== selectedSpecies) {
    throw new Error(`Your photo looks like a ${detected.toLowerCase()}, but you selected ${selectedSpecies.toLowerCase()}. Please correct the animal type or upload a clearer photo.`);
  }
  return detected;
}
