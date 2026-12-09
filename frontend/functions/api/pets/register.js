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
} from '../../_shared/pet-ai.js';

const PET_FIELDS = {
  breed: 80,
  color: 80,
  age: 40,
  gender: 20,
  marks: 300,
  microchip: 100,
};
const MAX_PETS_PER_ACCOUNT = 5;

function value(formData, key) {
  return String(formData.get(key) || '').trim();
}

async function ensurePetCapacity(env, ownerId) {
  let response;
  try {
    response = await fetch(
      `${supabaseBase(env)}/rest/v1/pets?owner_id=eq.${encodeURIComponent(ownerId)}&select=id&limit=${MAX_PETS_PER_ACCOUNT}`,
      { headers: serviceHeaders(env) },
    );
  } catch {
    throw new ApiError(503, 'Could not check your registered pets. Please try again.');
  }
  if (!response.ok) throw new ApiError(503, 'Could not check your registered pets. Please try again.');

  let pets;
  try {
    pets = await response.json();
  } catch {
    throw new ApiError(503, 'Could not check your registered pets. Please try again.');
  }
  if (!Array.isArray(pets)) throw new ApiError(503, 'Could not check your registered pets. Please try again.');
  if (pets.length >= MAX_PETS_PER_ACCOUNT) {
    throw new ApiError(409, `Each account can register up to ${MAX_PETS_PER_ACCOUNT} pets.`);
  }
}

async function uploadPhoto(env, ownerId, petId, image) {
  const extension = image.mime === 'image/png' ? 'png' : image.mime === 'image/webp' ? 'webp' : 'jpg';
  const path = `${ownerId}/pets/${petId}-1.${extension}`;
  let response;
  try {
    response = await fetch(`${supabaseBase(env)}/storage/v1/object/pet-photos/${path.split('/').map(encodeURIComponent).join('/')}`, {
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
    url: `${supabaseBase(env)}/storage/v1/object/public/pet-photos/${path.split('/').map(encodeURIComponent).join('/')}`,
  };
}

async function removePhoto(env, path) {
  if (!path) return;
  let response;
  try {
    response = await fetch(`${supabaseBase(env)}/storage/v1/object/pet-photos`, {
      method: 'DELETE',
      headers: serviceHeaders(env, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefixes: [path] }),
    });
  } catch {
    throw new ApiError(502, 'The pet record was not saved and its uploaded photo could not be cleaned up.');
  }
  if (!response.ok) throw new ApiError(502, 'The pet record was not saved and its uploaded photo could not be cleaned up.');
}

export async function onRequestPost({ request, env }) {
  let uploadedPath = '';
  try {
    const ownerId = await requireVerifiedUser(request, env);
    requireServiceConfig(env);
    await requireEmbeddingSchema(env, 'pets');
    await ensurePetCapacity(env, ownerId);
    const formData = await request.formData();
    const images = await readImages(formData, 1, 3);
    const name = value(formData, 'name');
    const species = value(formData, 'species');
    if (!name || name.length > 60) throw new ApiError(422, 'Pet name must be between 1 and 60 characters.');
    for (const [field, max] of Object.entries(PET_FIELDS)) {
      if (value(formData, field).length > max) throw new ApiError(422, `${field[0].toUpperCase()}${field.slice(1)} must be ${max} characters or fewer.`);
    }

    const verified = await verifyPetImages(images, species, env);
    const petId = crypto.randomUUID();
    const photo = await uploadPhoto(env, ownerId, petId, images[0]);
    uploadedPath = photo.path;
    const payload = {
      id: petId,
      owner_id: ownerId,
      name,
      species,
      breed: value(formData, 'breed') || null,
      color: value(formData, 'color') || null,
      age: value(formData, 'age') || null,
      gender: value(formData, 'gender') || null,
      marks: value(formData, 'marks') || null,
      microchip: value(formData, 'microchip') || null,
      photo_url: photo.url,
      embedding: toVectorLiteral(verified.embedding),
      embedding_model: vectorModel(),
      ai_verified_at: new Date().toISOString(),
    };

    let response;
    try {
      response = await fetch(`${supabaseBase(env)}/rest/v1/pets?select=id,name,species,breed,color,age,gender,photo_url,license_no,ai_verified_at`, {
        method: 'POST',
        headers: serviceHeaders(env, { 'Content-Type': 'application/json', Prefer: 'return=representation' }),
        body: JSON.stringify(payload),
      });
    } catch {
      throw new ApiError(502, 'The verified pet save could not be confirmed. Refresh your pet list before retrying.');
    }
    if (!response.ok) {
      await removePhoto(env, uploadedPath);
      uploadedPath = '';
      const databaseError = await response.json().catch(() => ({}));
      if (databaseError.message === `Each account can register up to ${MAX_PETS_PER_ACCOUNT} pets.`) {
        throw new ApiError(409, databaseError.message);
      }
      if (response.status === 429) throw new ApiError(429, 'You have reached the daily pet registration limit. Please try again tomorrow.');
      throw new ApiError(502, 'The verified pet could not be saved. Please try again.');
    }
    const rows = await response.json();
    if (!Array.isArray(rows) || !rows.length) throw new ApiError(502, 'The verified pet save could not be confirmed. Refresh your pet list before retrying.');
    return Response.json(rows[0], { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
