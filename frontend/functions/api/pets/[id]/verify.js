import {
  ApiError,
  errorResponse,
  readImages,
  requireEmbeddingSchema,
  requireServiceConfig,
  requireVerifiedUser,
  serviceHeaders,
  supabaseBase,
  toVectorLiteral,
  verifyPetImages,
  vectorModel,
} from '../../../_shared/pet-ai.js';

function encodeStoragePath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

async function readSavedPhoto(url, env) {
  const expectedPrefix = `${supabaseBase(env)}/storage/v1/object/public/pet-photos/`;
  if (typeof url !== 'string' || !url.startsWith(expectedPrefix)) {
    throw new ApiError(422, 'Upload a new clear photo to verify this pet.');
  }
  let response;
  try {
    response = await fetch(url);
  } catch {
    throw new ApiError(502, 'The saved photo could not be loaded. Please upload a new photo.');
  }
  if (!response.ok || !response.body) throw new ApiError(422, 'The saved photo is unavailable. Please upload a new photo.');
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 8 * 1024 * 1024) {
      await reader.cancel();
      throw new ApiError(413, 'The saved photo is larger than 8 MB. Please upload a smaller photo.');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  const formData = new FormData();
  formData.append('files', new File([bytes], 'saved-pet-photo', { type: response.headers.get('Content-Type') || 'image/jpeg' }));
  return readImages(formData, 1, 1);
}

async function uploadPhoto(env, ownerId, petId, image) {
  const extension = image.mime === 'image/png' ? 'png' : image.mime === 'image/webp' ? 'webp' : 'jpg';
  const path = `${ownerId}/pets/${petId}-verify-${crypto.randomUUID()}.${extension}`;
  let response;
  try {
    response = await fetch(`${supabaseBase(env)}/storage/v1/object/pet-photos/${encodeStoragePath(path)}`, {
      method: 'POST',
      headers: serviceHeaders(env, { 'Content-Type': image.mime, 'x-upsert': 'false' }),
      body: image.bytes,
    });
  } catch {
    throw new ApiError(502, 'The verified pet photo could not be uploaded. Please try again.');
  }
  if (!response.ok) throw new ApiError(502, 'The verified pet photo could not be uploaded. Please try again.');
  return {
    path,
    url: `${supabaseBase(env)}/storage/v1/object/public/pet-photos/${encodeStoragePath(path)}`,
  };
}

async function removePhoto(env, path) {
  let response;
  try {
    response = await fetch(`${supabaseBase(env)}/storage/v1/object/pet-photos`, {
      method: 'DELETE',
      headers: serviceHeaders(env, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefixes: [path] }),
    });
  } catch {
    throw new ApiError(502, 'The pet update failed and its uploaded photo could not be cleaned up.');
  }
  if (!response.ok) throw new ApiError(502, 'The pet update failed and its uploaded photo could not be cleaned up.');
}

export async function onRequestPost({ request, env, params }) {
  let uploadedPath = '';
  try {
    const ownerId = await requireVerifiedUser(request, env);
    requireServiceConfig(env);
    await requireEmbeddingSchema(env, 'pets');
    const petId = String(params.id || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(petId)) {
      throw new ApiError(404, 'Pet not found.');
    }
    const query = new URLSearchParams({ id: `eq.${petId}`, owner_id: `eq.${ownerId}`, select: 'id,species,photo_url' });
    let petResponse;
    try {
      petResponse = await fetch(`${supabaseBase(env)}/rest/v1/pets?${query}`, { headers: serviceHeaders(env) });
    } catch {
      throw new ApiError(502, 'This pet could not be loaded for verification. Please try again.');
    }
    if (!petResponse.ok) throw new ApiError(502, 'This pet could not be loaded for verification. Please try again.');
    const rows = await petResponse.json();
    if (!Array.isArray(rows) || !rows.length) throw new ApiError(404, 'Pet not found.');
    const pet = rows[0];
    const formData = await request.formData();
    const files = formData.getAll('files').filter((item) => item && typeof item.arrayBuffer === 'function');
    const images = files.length ? await readImages(formData, 1, 3) : await readSavedPhoto(pet.photo_url, env);
    const verified = await verifyPetImages(images, pet.species, env);

    const payload = {
      embedding: toVectorLiteral(verified.embedding),
      embedding_model: vectorModel(),
      ai_verified_at: new Date().toISOString(),
    };
    if (files.length) {
      const photo = await uploadPhoto(env, ownerId, petId, images[0]);
      uploadedPath = photo.path;
      payload.photo_url = photo.url;
    }
    let response;
    try {
      response = await fetch(`${supabaseBase(env)}/rest/v1/pets?id=eq.${petId}&owner_id=eq.${ownerId}&select=id,name,species,breed,color,age,gender,photo_url,license_no,ai_verified_at`, {
        method: 'PATCH',
        headers: serviceHeaders(env, { 'Content-Type': 'application/json', Prefer: 'return=representation' }),
        body: JSON.stringify(payload),
      });
    } catch {
      throw new ApiError(502, 'The pet update could not be confirmed. Refresh your pet list before retrying.');
    }
    if (!response.ok) {
      if (uploadedPath) {
        await removePhoto(env, uploadedPath);
        uploadedPath = '';
      }
      throw new ApiError(502, 'The verified pet could not be updated. Please try again.');
    }
    const updated = await response.json();
    if (!Array.isArray(updated) || !updated.length) throw new ApiError(502, 'The pet update could not be confirmed. Refresh your pet list before retrying.');
    return Response.json(updated[0]);
  } catch (error) {
    return errorResponse(error);
  }
}
