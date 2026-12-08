// Real image similarity: CLIP ViT-B/32 runs in the browser via transformers.js (no API key, no server).
// The model (~90 MB) downloads once and is cached by the browser. Output is a normalised 512-d vector
// that is stored in Postgres (pgvector) and compared with cosine distance.
let extractorPromise;

async function getExtractor() {
  if (!extractorPromise) {
    extractorPromise = import('@xenova/transformers').then(async ({ pipeline, env }) => {
      env.allowLocalModels = false;
      return pipeline('image-feature-extraction', 'Xenova/clip-vit-base-patch32');
    });
  }
  return extractorPromise;
}

export async function embedImage(fileOrUrl) {
  const extractor = await getExtractor();
  const src = fileOrUrl instanceof Blob ? URL.createObjectURL(fileOrUrl) : fileOrUrl;
  try {
    const out = await extractor(src);
    const v = Array.from(out.data);
    const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
    return v.map((x) => x / norm);
  } finally {
    if (fileOrUrl instanceof Blob) URL.revokeObjectURL(src);
  }
}

/** pgvector accepts the text form "[0.1,0.2,...]". */
export const toVector = (arr) => `[${arr.join(',')}]`;
