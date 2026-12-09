import { analyzeImages, errorResponse, readImages, requireEmbeddingSchema, requireServiceConfig, requireVerifiedUser } from '../../_shared/pet-ai.js';

export async function onRequestPost({ request, env }) {
  try {
    await requireVerifiedUser(request, env);
    requireServiceConfig(env);
    await requireEmbeddingSchema(env, 'lost_reports');
    const images = await readImages(await request.formData(), 1, 5);
    return Response.json(await analyzeImages(images, env));
  } catch (error) {
    return errorResponse(error);
  }
}
