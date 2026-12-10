// Visual photo embeddings for pet matching (server when configured, browser CLIP fallback).
import { supabase } from './supabase';

const AI_URL = (import.meta.env.VITE_AI_URL || '').replace(/\/$/, '');
const MODEL = 'Xenova/clip-vit-base-patch32';

export const toVector = (arr) => `[${arr.join(',')}]`;

function embeddingModelFor(result) {
  if (result.embedding_model) return result.embedding_model;
  const model = String(result.model || 'unknown').split('/').pop().toLowerCase();
  return model.includes('clip-vit-base-patch') ? model : `legacy:${model}`;
}

// ---------- server ----------
async function embedServer(files) {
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
  if (!result.embedding) throw new Error('No photo embedding returned by AI service.');
  return {
    model: result.model || MODEL,
    embedding_model: embeddingModelFor(result),
    embedding: result.embedding,
  };
}

// ---------- browser ----------
let embedderP;
const tf = () => import('@xenova/transformers').then((m) => { m.env.allowLocalModels = false; return m; });

const getEmbedder = () => (embedderP ||= tf().then(async (m) => ({
  m,
  processor: await m.AutoProcessor.from_pretrained(MODEL),
  model: await m.CLIPVisionModelWithProjection.from_pretrained(MODEL),
})));

const unit = (v) => { const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1; return v.map((x) => x / n); };

async function embedBrowser(files) {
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

/** Compute a visual embedding for matching (throws if neither server nor browser model succeeds). */
export async function getPhotoEmbedding(files) {
  if (AI_URL) {
    try { return await embedServer(files); } catch (e) { if (e.fatal) throw e; /* fall back to browser model */ }
  }
  try {
    return await embedBrowser(files);
  } catch (e) {
    console.error(e);
    const detail = e instanceof Error ? e.message : String(e);
    throw new Error(`Could not prepare photo for matching: ${detail}.`);
  }
}

/** Best-effort embedding generation that never blocks report submission if AI is unavailable. */
export async function tryGetPhotoEmbedding(files) {
  try {
    return await getPhotoEmbedding(files);
  } catch (e) {
    console.warn('Skipping optional AI embedding:', e);
    return null;
  }
}
