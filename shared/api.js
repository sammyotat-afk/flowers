const FLOWER_CHOICES = [
  "red roses",
  "white tulips",
  "pink carnations",
  "yellow daisies",
  "purple orchids",
  "white lilies",
  "pink peonies",
  "sunflowers",
  "lavender",
  "red tulips",
  "blue hydrangeas",
  "orange marigolds",
];

const FLOWER_IMAGE_MAP = {
  "red roses": "https://bayfreshflowers.ca/wp-content/uploads/2021/03/efa92b38-01d4-405d-a049-735b4638fdc0.jpg",
  "white tulips": "https://flobadesign.ca/wp-content/uploads/2025/05/tulips-bouquet-vancouver.webp",
  "pink carnations": "https://asset.bloomnation.com/c_fill,d_vendor:global:catalog:product:image.png,f_auto,fl_preserve_transparency,h_2000,q_auto,w_2000/v1714516515/vendor/9260/catalog/product/2/0/20240330070827_file_6607ba6b5c719_6607bb06dc618.webp",
  "yellow daisies": "https://fiftyflowers.com/cdn/shop/files/yellow-daisy-flowers-wholesale-flowers-vase_ac200_9zfc3.webp?v=1767734453&width=800",
  "purple orchids": "https://gulmahal.in/wp-content/uploads/2024/09/Purple-Orchid-Bouquet-in-Hyderabad-Bangalore-Mumbai-Delhi-and-more.webp",
  "white lilies": "https://cdn.pixabay.com/photo/2015/02/11/20/06/lilies-632997_1280.jpg",
  "pink peonies": "https://cdn.pixabay.com/photo/2020/06/28/13/39/peonies-5349341_1280.jpg",
  sunflowers: "https://thebloombox.sg/cdn/shop/files/TBB_28of120__01.jpg?v=1711793668&width=1500",
  lavender: "https://cdn.pixabay.com/photo/2022/06/16/10/56/lavender-7265667_1280.jpg",
  "red tulips": "https://cdn.pixabay.com/photo/2021/05/17/15/47/red-tulips-6261126_1280.jpg",
  "blue hydrangeas": "https://cdn.pixabay.com/photo/2015/07/12/19/36/hydrangea-842370_1280.jpg",
  "orange marigolds": "https://cdn.pixabay.com/photo/2024/07/12/15/35/orange-8890654_1280.jpg",
};

const LEONARDO_BASE = "https://cloud.leonardo.ai/api/rest";
const DEFAULT_WRAP_COLOR = "white";
const ENCRYPTED_MAGIC = "ENCV1";
const PASSWORD_HEADER = "x-app-password";

function toJson(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function getRuntimeEnv(explicitEnv = {}) {
  const processEnv = typeof process !== "undefined" && process.env ? process.env : {};
  return { ...processEnv, ...explicitEnv };
}

function isAuthorized(request, runtimeEnv) {
  const configuredPassword = runtimeEnv.APP_PASSWORD;
  if (!configuredPassword) {
    return true;
  }

  const suppliedPassword = request.headers.get(PASSWORD_HEADER);
  return suppliedPassword === configuredPassword;
}

async function readJsonBody(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

function inferExtension(urlOrPath = "") {
  const lower = urlOrPath.toLowerCase();
  if (lower.endsWith(".jpeg") || lower.endsWith(".jpg")) return "jpg";
  if (lower.endsWith(".png")) return "png";
  if (lower.endsWith(".webp")) return "webp";
  return "jpg";
}

function contentTypeToExt(contentType = "") {
  const lower = contentType.toLowerCase();
  if (lower.includes("jpeg") || lower.includes("jpg")) return "jpg";
  if (lower.includes("png")) return "png";
  if (lower.includes("webp")) return "webp";
  return "jpg";
}

function textFromBytes(bytes) {
  return new TextDecoder().decode(bytes);
}

function extToMime(ext) {
  const normalized = (ext || "jpg").toLowerCase();
  if (normalized === "png") return "image/png";
  if (normalized === "webp") return "image/webp";
  return "image/jpeg";
}

async function deriveAesKey(secret, saltBytes) {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "PBKDF2" },
    false,
    ["deriveKey"],
  );

  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: saltBytes,
      iterations: 120000,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"],
  );
}

async function decryptReferenceImage(encryptedBytes, secret) {
  const bytes = new Uint8Array(encryptedBytes);
  const magicBytes = bytes.slice(0, 5);
  const magic = textFromBytes(magicBytes);
  if (magic !== ENCRYPTED_MAGIC) {
    throw new Error("Encrypted image file has invalid format header");
  }

  const salt = bytes.slice(5, 21);
  const iv = bytes.slice(21, 33);
  const extLength = bytes[33];
  const extStart = 34;
  const extEnd = extStart + extLength;
  const extension = textFromBytes(bytes.slice(extStart, extEnd));
  const cipherBytes = bytes.slice(extEnd);

  const key = await deriveAesKey(secret, salt);
  const plainBuffer = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv,
    },
    key,
    cipherBytes,
  );

  return {
    extension: extension || "jpg",
    bytes: new Uint8Array(plainBuffer),
  };
}

function leoHeaders(apiKey, withJsonContentType = true) {
  const headers = {
    accept: "application/json",
    authorization: `Bearer ${apiKey}`,
  };

  if (withJsonContentType) {
    headers["content-type"] = "application/json";
  }

  return headers;
}

async function uploadReferenceImageToLeonardo(apiKey, imageBytes, extension) {
  const initRes = await fetch(`${LEONARDO_BASE}/v1/init-image`, {
    method: "POST",
    headers: leoHeaders(apiKey, true),
    body: JSON.stringify({ extension }),
  });

  if (!initRes.ok) {
    throw new Error(`Failed to get Leonardo upload URL (${initRes.status})`);
  }

  const initData = await initRes.json();
  const uploadData = initData.uploadInitImage;
  let uploadFields = uploadData.fields;
  if (typeof uploadFields === "string") {
    uploadFields = JSON.parse(uploadFields);
  }

  const s3Form = new FormData();
  Object.entries(uploadFields).forEach(([k, v]) => s3Form.append(k, v));
  s3Form.append(
    "file",
    new Blob([imageBytes], { type: extToMime(extension) }),
    `reference.${extension}`,
  );

  const uploadRes = await fetch(uploadData.url, {
    method: "POST",
    body: s3Form,
  });

  if (!uploadRes.ok) {
    throw new Error(`Failed to upload reference image (${uploadRes.status})`);
  }

  return uploadData.id;
}

async function getReferenceImageBytes(request, env) {
  const encryptedUrl = env.REFERENCE_IMAGE_ENC_URL || new URL("/assets/reference.enc", request.url).toString();
  const encryptedSecret = env.REFERENCE_IMAGE_SECRET;

  const encryptedRes = await fetch(encryptedUrl);
  if (encryptedRes.ok) {
    if (!encryptedSecret) {
      throw new Error("REFERENCE_IMAGE_SECRET is required when using encrypted reference image");
    }
    const encryptedBytes = new Uint8Array(await encryptedRes.arrayBuffer());
    return decryptReferenceImage(encryptedBytes, encryptedSecret);
  }

  const configuredPlainPath = env.REFERENCE_IMAGE_URL || env.REFERENCE_IMAGE;
  const plainUrl = configuredPlainPath
    ? new URL(configuredPlainPath, request.url).toString()
    : new URL("/steph4HDtrimmed.jpg", request.url).toString();
  const plainRes = await fetch(plainUrl);
  if (!plainRes.ok) {
    throw new Error("No reference image found. Provide /assets/reference.enc or REFERENCE_IMAGE_URL.");
  }

  const contentType = plainRes.headers.get("content-type") || "";
  const extension = env.REFERENCE_IMAGE_EXT || contentTypeToExt(contentType) || inferExtension(plainUrl);
  const bytes = new Uint8Array(await plainRes.arrayBuffer());

  return { extension, bytes };
}

async function createGeneration(apiKey, prompt, imageId) {
  const payload = {
    model: "gemini-2.5-flash-image",
    public: true,
    parameters: {
      prompt,
      prompt_enhance: "OFF",
      quantity: 1,
      seed: 2028868803,
      style_ids: ["111dc692-d470-4eec-b791-3475abac4c46"],
      width: 1024,
      height: 1024,
      guidances: {
        image_reference: [
          {
            image: {
              id: imageId,
              type: "UPLOADED",
            },
            strength: "MID",
          },
        ],
      },
    },
  };

  const generationRes = await fetch(`${LEONARDO_BASE}/v2/generations`, {
    method: "POST",
    headers: leoHeaders(apiKey, true),
    body: JSON.stringify(payload),
  });

  if (!generationRes.ok) {
    const text = await generationRes.text();
    throw new Error(`Failed to start generation (${generationRes.status}): ${text}`);
  }

  const generationData = await generationRes.json();
  return generationData?.generate?.generationId;
}

async function getGenerationStatus(apiKey, generationId) {
  const statusRes = await fetch(`${LEONARDO_BASE}/v1/generations/${generationId}`, {
    method: "GET",
    headers: leoHeaders(apiKey, false),
  });

  if (!statusRes.ok) {
    throw new Error(`Failed to fetch generation status (${statusRes.status})`);
  }

  const statusData = await statusRes.json();
  const generated = statusData?.generations_by_pk?.generated_images || [];
  if (generated.length > 0 && generated[0]?.url) {
    return { status: "complete", imageUrl: generated[0].url };
  }

  return { status: "pending", imageUrl: null };
}

export async function handleFlowers(_request, env = {}) {
  const runtimeEnv = getRuntimeEnv(env);
  if (!isAuthorized(_request, runtimeEnv)) {
    return toJson({ error: "Unauthorized" }, 401);
  }

  const images = {};

  for (const flower of FLOWER_CHOICES) {
    if (FLOWER_IMAGE_MAP[flower]) {
      images[flower] = FLOWER_IMAGE_MAP[flower];
    }
  }

  const ttlSeconds = Number(runtimeEnv.FLOWER_IMAGE_CACHE_SECONDS || 3600);
  const protectedMode = Boolean(runtimeEnv.APP_PASSWORD);
  const cacheControl = protectedMode ? "no-store" : `public, max-age=${ttlSeconds}`;
  return new Response(JSON.stringify(images), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": cacheControl,
      ...(protectedMode ? { vary: PASSWORD_HEADER } : {}),
    },
  });
}

export async function handleGenerate(request, env = {}) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }

  const runtimeEnv = getRuntimeEnv(env);
  if (!isAuthorized(request, runtimeEnv)) {
    return toJson({ error: "Unauthorized" }, 401);
  }

  const apiKey = runtimeEnv.LEONARDO_API_KEY;
  if (!apiKey) {
    return toJson({ error: "LEONARDO_API_KEY environment variable is not set" }, 500);
  }

  try {
    if (request.method === "GET") {
      const url = new URL(request.url);
      const generationId = url.searchParams.get("generation_id");
      if (!generationId) {
        return toJson({ error: "generation_id is required" }, 400);
      }

      const status = await getGenerationStatus(apiKey, generationId);
      return toJson({ success: true, generation_id: generationId, status: status.status, image_url: status.imageUrl });
    }

    if (request.method !== "POST") {
      return toJson({ error: "Method not allowed" }, 405);
    }

    const body = await readJsonBody(request);
    const flowerType = body.flower_type || runtimeEnv.FLOWER_TYPE || "red roses";
    const wrapColor = body.wrap_color || DEFAULT_WRAP_COLOR;

    const { extension, bytes } = await getReferenceImageBytes(request, runtimeEnv);
    const imageId = await uploadReferenceImageToLeonardo(apiKey, bytes, extension);

    const prompt = `add a cute bouquet of ${flowerType} in my hands, wrapped nicely in ${wrapColor} paper`;
    const generationId = await createGeneration(apiKey, prompt, imageId);
    if (!generationId) {
      throw new Error("Leonardo returned no generation ID");
    }

    return toJson({
      success: true,
      status: "started",
      generation_id: generationId,
    });
  } catch (error) {
    return toJson({ error: error instanceof Error ? error.message : "Unexpected error" }, 500);
  }
}
