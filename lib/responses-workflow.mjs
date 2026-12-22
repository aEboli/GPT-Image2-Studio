import { DEFAULT_REASONING_EFFORT } from "./studio-constants.mjs";
import { requestWithReasoningFallback } from "./reasoning-effort.mjs";
import { formatHttpErrorMessage } from "./error-formatting.mjs";
import { normalizeApiBaseUrl } from "./api-base-url.mjs";
import { normalizeGrokImageQuality, normalizeImageQuality } from "./image-quality-options.mjs";
import { buildImageOptionParameters, isGptImage26, normalizeImageOptions, normalizeGptImage26Size } from "./image-model-capabilities.mjs";
import { upstreamStreamFetch } from "./upstream-stream-fetch.mjs";
import {
  getDefaultGenerationSize,
  getDefaultModelProtocolImageSize,
  getGenerationSizeOptions,
  normalizeModelProtocolImageSize,
} from "./generation-size-options.mjs";
import {
  API_ENDPOINT_CHAT_COMPLETIONS,
  API_ENDPOINT_IMAGE_EDITS,
  API_ENDPOINT_IMAGE_GENERATIONS,
  API_ENDPOINT_RESPONSES,
  normalizeApiEndpointPath,
  normalizeGrokEndpointPath,
} from "./image-route-config.mjs";

const textEncoder = new TextEncoder();
export const DEFAULT_RESPONSE_RECOVERY_MAX_POLLS = 4;
export const DEFAULT_RESPONSE_RECOVERY_POLL_DELAY_MS = 1000;
export const SINGLE_IMAGE_FIELD_NAME = "image";
export const MULTI_IMAGE_FIELD_NAME = "image[]";
export const GROK_MAX_REFERENCE_IMAGES = 5;
const GEMINI_IMAGE_ASPECT_RATIOS = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"];
const PIXEL_IMAGE_SIZE_RATIOS = [
  "1:1",
  "4:3",
  "3:4",
  "3:2",
  "2:3",
  "5:4",
  "4:5",
  "16:9",
  "9:16",
  "21:9",
  "9:21",
  "2:1",
  "1:2",
  "3:1",
  "1:3",
];
const PIXEL_IMAGE_SIZE_CASE_MAP = new Map(
  PIXEL_IMAGE_SIZE_RATIOS
    .flatMap((ratio) => getGenerationSizeOptions(ratio))
    .map((option) => [option.value.toLowerCase(), option.value]),
);

function normalizePixelImageSize(size, aspectRatio = "") {
  const normalizedSize = String(size || "").trim().toLowerCase();
  const exactSize = PIXEL_IMAGE_SIZE_CASE_MAP.get(normalizedSize);
  if (exactSize) {
    return exactSize;
  }

  const normalizedRatio = String(aspectRatio || "").trim().toLowerCase();
  const ratio = PIXEL_IMAGE_SIZE_RATIOS.find((candidate) => candidate.toLowerCase() === normalizedRatio);
  return getDefaultGenerationSize(ratio || "4:5");
}

function hasReferenceImageInputs(referenceImages) {
  return filterUsableImageInputs(referenceImages).length > 0;
}

function isGeminiImageGenerationModel(model) {
  const normalized = String(model || "").trim().toLowerCase();
  return normalized.includes("gemini") && (
    normalized.includes("image") ||
    normalized.includes("banana") ||
    normalized.includes("图像") ||
    normalized.includes("生图")
  );
}

function getEffectiveDirectEndpointPath(endpointPath, referenceImages) {
  const normalizedEndpointPath = normalizeApiEndpointPath(endpointPath, API_ENDPOINT_IMAGE_GENERATIONS);
  const hasUsableReferences = hasReferenceImageInputs(referenceImages);
  if (normalizedEndpointPath === API_ENDPOINT_IMAGE_GENERATIONS && hasUsableReferences) {
    return API_ENDPOINT_IMAGE_EDITS;
  }
  // `images/edits` cannot be satisfied without a source image, so a configured edit
  // endpoint with nothing usable to send falls back to text-to-image instead of
  // posting an empty upload the upstream service would reject.
  if (normalizedEndpointPath === API_ENDPOINT_IMAGE_EDITS && !hasUsableReferences) {
    return API_ENDPOINT_IMAGE_GENERATIONS;
  }
  return normalizedEndpointPath;
}

function getEffectiveGrokEndpointPath(endpointPath, referenceImages) {
  const normalizedEndpointPath = normalizeGrokEndpointPath(endpointPath, API_ENDPOINT_IMAGE_GENERATIONS);
  const hasUsableReferences = hasReferenceImageInputs(referenceImages);
  if (normalizedEndpointPath === API_ENDPOINT_IMAGE_GENERATIONS && hasUsableReferences) {
    return API_ENDPOINT_IMAGE_EDITS;
  }
  if (normalizedEndpointPath === API_ENDPOINT_IMAGE_EDITS && !hasUsableReferences) {
    return API_ENDPOINT_IMAGE_GENERATIONS;
  }
  return normalizedEndpointPath;
}

// Many OpenAI-compatible relays only read the singular `image` multipart field and
// report a missing image when they receive the official `image[]` array form. Detect
// that specific rejection so a multi-reference edit can be retried in the shape the
// relay understands instead of failing the whole item.
//
// `hasErrorPayload` lets a 2xx response qualify: relays commonly answer this refusal with
// HTTP 200 and an `error` object, so gating on 4xx alone would skip every recovery path.
// The error text must still name a missing image, so a moderation refusal or a quota
// error never walks the fallback ladder.
export function isMissingMultipartImageFieldError({ status, body, hasErrorPayload = false } = {}) {
  const httpStatus = Number(status);
  const isRejectionStatus = httpStatus === 400 || httpStatus === 422;
  const isSuccessStatusWithError = hasErrorPayload && httpStatus >= 200 && httpStatus < 300;
  if (!isRejectionStatus && !isSuccessStatusWithError) {
    return false;
  }

  const normalizedBody = String(body || "").toLowerCase();
  if (!normalizedBody) {
    return false;
  }

  return (
    /image[\s_]*(file|url)?[^.\n]{0,40}\b(is\s+)?required/.test(normalizedBody) ||
    /(missing|no)\b[^.\n]{0,40}\bimage\b/.test(normalizedBody) ||
    /image[\s_]*(file|url)\b[^.\n]{0,40}\b(not\s+found|empty)/.test(normalizedBody)
  );
}

export const TRUNCATED_UPSTREAM_STREAM_MESSAGE = "上游流式连接在事件传输中途断开，最后一个事件未完整接收。";

function isRetryableStreamReadError(error) {
  return error instanceof Error && /terminated|socket|aborted|network|connection|reset/i.test(error.message);
}

function getAbortMessage(reason, fallbackMessage = "上游图片生成请求已取消。") {
  if (reason instanceof Error && reason.message.trim()) {
    return reason.message;
  }

  if (typeof reason === "string" && reason.trim()) {
    return reason.trim();
  }

  return fallbackMessage;
}

function createAbortError(reason, fallbackMessage) {
  if (reason?.name === "AbortError") {
    return reason;
  }

  const error = new Error(getAbortMessage(reason, fallbackMessage), reason instanceof Error ? { cause: reason } : undefined);
  error.name = "AbortError";
  return error;
}

function throwIfAborted(signal) {
  if (signal?.aborted) {
    throw createAbortError(signal.reason);
  }
}

function awaitWithAbort(promise, signal) {
  if (!signal || typeof signal.addEventListener !== "function") {
    return promise;
  }

  if (signal.aborted) {
    void Promise.resolve(promise).catch(() => {});
    return Promise.reject(createAbortError(signal.reason));
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      signal.removeEventListener?.("abort", onAbort);
    };
    const finish = (callback, value) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      callback(value);
    };
    const onAbort = () => {
      finish(reject, createAbortError(signal.reason));
    };

    signal.addEventListener("abort", onAbort, { once: true });
    Promise.resolve(promise).then(
      (value) => finish(resolve, value),
      (error) => finish(reject, error),
    );

    if (signal.aborted) {
      onAbort();
    }
  });
}

async function fetchWithAbort(fetchImpl, url, init, signal) {
  throwIfAborted(signal);
  const requestInit = signal ? { ...init, signal } : init;
  return awaitWithAbort(Promise.resolve().then(() => fetchImpl(url, requestInit)), signal);
}

const FETCH_FAILURE_DETAIL_MAX_DEPTH = 6;
const FETCH_FAILURE_DETAIL_MAX_LENGTH = 300;

// Node's fetch reports every transport failure as a bare `TypeError: fetch failed`
// and hides the actual reason -- ECONNRESET, socket hang up, UND_ERR_CONNECT_TIMEOUT,
// ENOTFOUND, a TLS error -- one or more levels down in `cause`. Reporting only the
// head message told users nothing about whether the relay refused the connection,
// dropped it mid-stream, or timed out, so walk the chain and keep every distinct
// code and message. undici also raises AggregateError (one entry per resolved
// address), whose real detail only lives in `errors`.
function collectErrorChainLinks(error) {
  const links = [];
  const seen = new Set();
  const queue = [{ value: error, depth: 0 }];

  while (queue.length > 0) {
    const { value, depth } = queue.shift();
    if (!value || typeof value !== "object" || depth > FETCH_FAILURE_DETAIL_MAX_DEPTH || seen.has(value)) {
      continue;
    }

    seen.add(value);
    links.push(value);

    if (Array.isArray(value.errors)) {
      for (const nested of value.errors) {
        queue.push({ value: nested, depth: depth + 1 });
      }
    }

    if (value.cause) {
      queue.push({ value: value.cause, depth: depth + 1 });
    }
  }

  return links;
}

function formatErrorChainLink(link) {
  const code = String(link?.code ?? "").trim();
  const message = String(link?.message ?? "").trim();
  if (!message) {
    return code;
  }

  return code && !message.includes(code) ? `${code}: ${message}` : message;
}

export function formatFetchFailureDetail(error) {
  if (typeof error === "string") {
    return error.trim();
  }

  if (!error || typeof error !== "object") {
    return typeof error === "number" || typeof error === "boolean" ? String(error) : "";
  }

  const labels = [];
  for (const link of collectErrorChainLinks(error)) {
    const label = formatErrorChainLink(link);
    // A bare code repeated by the next link's message ("ECONNREFUSED" then
    // "connect ECONNREFUSED 127.0.0.1:443") adds nothing, so keep only labels no
    // other label already spells out.
    if (label && !labels.includes(label)) {
      labels.push(label);
    }
  }

  const distinctLabels = labels.filter(
    (label, index) => !labels.some((other, otherIndex) => otherIndex !== index && other.includes(label)),
  );

  if (distinctLabels.length === 0) {
    return "";
  }

  const [head, ...tail] = distinctLabels;
  const detail = tail.length > 0 ? `${head}（${tail.join("；")}）` : head;
  return detail.length > FETCH_FAILURE_DETAIL_MAX_LENGTH
    ? `${detail.slice(0, FETCH_FAILURE_DETAIL_MAX_LENGTH - 1)}…`
    : detail;
}

async function readResponseText(response, signal) {
  throwIfAborted(signal);
  return awaitWithAbort(Promise.resolve().then(() => response.text()), signal);
}

async function readResponseArrayBuffer(response, signal) {
  throwIfAborted(signal);
  return awaitWithAbort(Promise.resolve().then(() => response.arrayBuffer()), signal);
}

function normalizeRequestTimeoutMs(value) {
  const timeoutMs = Number(value);
  return Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.max(1, Math.floor(timeoutMs)) : 0;
}

function createRequestAbortScope({ signal, timeoutMs } = {}) {
  const normalizedTimeoutMs = normalizeRequestTimeoutMs(timeoutMs);
  if (!normalizedTimeoutMs || typeof AbortController !== "function") {
    return {
      signal,
      didTimeout() {
        return false;
      },
      dispose() {},
    };
  }

  const controller = new AbortController();
  let timedOut = false;
  const abort = (reason) => {
    if (!controller.signal.aborted) {
      controller.abort(reason);
    }
  };
  const onExternalAbort = () => abort(signal?.reason);
  if (signal?.aborted) {
    onExternalAbort();
  } else if (typeof signal?.addEventListener === "function") {
    signal.addEventListener("abort", onExternalAbort, { once: true });
  }

  const timeout = setTimeout(() => {
    if (controller.signal.aborted) {
      return;
    }
    timedOut = true;
    abort(new Error(`上游图片生成请求超时（${normalizedTimeoutMs}ms）。`));
  }, normalizedTimeoutMs);

  return {
    signal: controller.signal,
    didTimeout() {
      return timedOut;
    },
    dispose() {
      clearTimeout(timeout);
      signal?.removeEventListener?.("abort", onExternalAbort);
    },
  };
}

function cancelReaderWhenAborted(reader, signal) {
  if (!signal || typeof signal.addEventListener !== "function" || typeof reader?.cancel !== "function") {
    return () => {};
  }

  const onAbort = () => {
    void Promise.resolve()
      .then(() => reader.cancel(createAbortError(signal.reason)))
      .catch(() => {});
  };
  signal.addEventListener("abort", onAbort, { once: true });
  if (signal.aborted) {
    onAbort();
  }

  return () => {
    signal.removeEventListener?.("abort", onAbort);
  };
}

export function normalizeBaseUrl(baseUrl) {
  return normalizeApiBaseUrl(baseUrl);
}

export function normalizeBase64(value) {
  return value.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "").trim();
}

// A reference the caller already uploaded carries `fileId`. Sending the identifier instead
// of the data URL keeps a 20-item suite from re-transmitting the same megabytes per item.
// Anything without a usable identifier stays inline, so a partial upload still works.
function buildResponsesImageContent(referenceImage) {
  const fileId = String(referenceImage?.fileId || "").trim();
  if (fileId) {
    return { type: "input_image", file_id: fileId };
  }
  return {
    type: "input_image",
    image_url: `data:${referenceImage.mimeType};base64,${referenceImage.base64}`,
  };
}

export function buildResponsesInput({ prompt, referenceImages = [], referenceImageLabels = [] }) {
  const images = Array.isArray(referenceImages)
    ? referenceImages.filter(Boolean)
    : referenceImages
      ? [referenceImages]
      : [];
  const labels = Array.isArray(referenceImageLabels) ? referenceImageLabels : [];

  const content = [
    {
      type: "input_text",
      text: prompt,
    },
  ];

  images.forEach((referenceImage, index) => {
    const label = String(labels[index] || "").trim();
    if (label) {
      content.push({
        type: "input_text",
        text: label,
      });
    }

    content.push(buildResponsesImageContent(referenceImage));
  });

  return [
    {
      role: "user",
      content,
    },
  ];
}

export function createResponsesRequestBody({
  prompt,
  referenceImages,
  referenceImageLabels,
  size,
  aspectRatio,
  quality,
  format = "png",
  background = "opaque",
  responsesModel,
  imageModel = "",
  requestImageModel = imageModel,
  includeImageToolModel = true,
  reasoningEffort = DEFAULT_REASONING_EFFORT,
  stream = true,
  imageOptions,
}) {
  const advanced = buildImageOptionParameters(imageOptions, { imageModel, format, endpointPath: "responses", referenceCount: referenceImages?.length || 0 });
  return {
    model: responsesModel,
    input: buildResponsesInput({ prompt, referenceImages, referenceImageLabels }),
    reasoning: {
      effort: reasoningEffort,
    },
    stream: format === "svg" ? false : stream,
    tool_choice: {
      type: "image_generation",
    },
    tools: [
      {
        type: "image_generation",
        ...(includeImageToolModel !== false && String(requestImageModel || "").trim() ? { model: String(requestImageModel).trim() } : {}),
        size: isGptImage26(imageModel) ? normalizeGptImage26Size(normalizeImageOptions(imageOptions).size || size) : normalizePixelImageSize(size, aspectRatio),
        quality: normalizeImageQuality(quality, { imageModel }),
        output_format: format,
        background: background === "transparent" ? "transparent" : "opaque",
        ...advanced,
      },
    ],
  };
}

export function createDirectImageRequestBody({
  prompt,
  size,
  aspectRatio,
  quality,
  format = "png",
  background = "opaque",
  imageModel = "gpt-image-2",
  requestImageModel = imageModel,
  stream = false,
  imageOptions,
}) {
  const advanced = buildImageOptionParameters(imageOptions, { imageModel, format });
  const canStream = stream && !["gif", "svg"].includes(format);
  return {
    model: requestImageModel || imageModel || "gpt-image-2",
    prompt,
    size: isGptImage26(imageModel) ? normalizeGptImage26Size(normalizeImageOptions(imageOptions).size || size) : normalizePixelImageSize(size, aspectRatio),
    quality: normalizeImageQuality(quality, { imageModel }),
    ...(!isGptImage26(imageModel) ? { response_format: "b64_json" } : {}),
    output_format: format,
    ...(background === "transparent" ? { background: "transparent" } : {}),
    n: 1,
    ...(canStream ? { stream: true, partial_images: 2 } : {}),
    ...advanced,
  };
}

const GROK_IMAGE_ASPECT_RATIOS = [
  "1:1",
  "16:9",
  "9:16",
  "4:3",
  "3:4",
  "3:2",
  "2:3",
  "2:1",
  "1:2",
  "19.5:9",
  "9:19.5",
  "20:9",
  "9:20",
  "21:9",
  "5:2",
];

function getGrokImageAspectRatio(size = "", aspectRatio = "") {
  const normalizedAspectRatio = String(aspectRatio || "").trim().toLowerCase();
  const exactMatch = GROK_IMAGE_ASPECT_RATIOS.find((candidate) => candidate.toLowerCase() === normalizedAspectRatio);
  if (exactMatch) {
    return exactMatch;
  }

  const dimensions = getImageSizeDimensions(size);
  const requestRatio = dimensions ? dimensions.width / dimensions.height : getAspectRatioValue(normalizedAspectRatio);
  if (!requestRatio || !Number.isFinite(requestRatio)) {
    return "1:1";
  }

  return GROK_IMAGE_ASPECT_RATIOS
    .reduce((best, candidate) => {
      const [candidateWidth, candidateHeight] = candidate.split(":").map(Number);
      const [bestWidth, bestHeight] = best.split(":").map(Number);
      const candidateDistance = Math.abs(Math.log(requestRatio / (candidateWidth / candidateHeight)));
      const bestDistance = Math.abs(Math.log(requestRatio / (bestWidth / bestHeight)));
      return candidateDistance < bestDistance ? candidate : best;
    }, "1:1");
}

function getGrokImageResolution(size = "") {
  const normalizedSize = String(size || "").trim().toLowerCase();
  if (normalizedSize === "2k" || normalizedSize === "2.5k" || normalizedSize === "max" || normalizedSize === "maximum") {
    return "2k";
  }

  const dimensions = getImageSizeDimensions(size);
  return dimensions && Math.max(dimensions.width, dimensions.height) > 1536 ? "2k" : "1k";
}

function getGrokReferenceImages(referenceImages, sourceImage) {
  const inputs = Array.isArray(referenceImages) && referenceImages.length > 0
    ? referenceImages
    : referenceImages && !Array.isArray(referenceImages)
      ? [referenceImages]
      : sourceImage
        ? [sourceImage]
        : [];
  return filterUsableImageInputs(inputs);
}

function createGrokImageUrl(referenceImage) {
  const mimeType = String(referenceImage?.mimeType || referenceImage?.type || "image/png").trim() || "image/png";
  return `data:${mimeType};base64,${normalizeBase64(String(referenceImage?.base64 || ""))}`;
}

export function createGrokImageGenerationRequestBody({
  prompt,
  referenceImages = [],
  referenceImageLabels = [],
  size,
  quality,
  aspectRatio,
  imageModel = "grok-imagine-image-2.0",
}) {
  const images = getGrokReferenceImages(referenceImages);
  if (images.length > GROK_MAX_REFERENCE_IMAGES) {
    throw new Error(`Grok 单次编辑最多支持 ${GROK_MAX_REFERENCE_IMAGES} 张参考图。`);
  }
  const labels = Array.isArray(referenceImageLabels) ? referenceImageLabels : [];
  const body = {
    model: String(imageModel || "grok-imagine-image-2.0").trim() || "grok-imagine-image-2.0",
    prompt: buildImageEditPromptWithReferenceLabels(prompt, labels),
    response_format: "b64_json",
    n: 1,
    aspect_ratio: getGrokImageAspectRatio(size, aspectRatio),
    resolution: getGrokImageResolution(size),
    quality: normalizeGrokImageQuality(quality),
  };

  if (images.length === 1) {
    body.image = {
      type: "image_url",
      url: createGrokImageUrl(images[0]),
    };
  } else if (images.length > 1) {
    body.images = images.map((image) => ({
      type: "image_url",
      url: createGrokImageUrl(image),
    }));
  }

  return body;
}

function getImageSizeDimensions(size = "") {
  const match = String(size || "").trim().toLowerCase().match(/^(\d+)x(\d+)$/);
  if (!match) {
    return null;
  }

  const width = Number(match[1]);
  const height = Number(match[2]);
  return Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0
    ? { width, height }
    : null;
}

function getAspectRatioValue(aspectRatio) {
  const match = /^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/u.exec(String(aspectRatio || "").trim());
  if (!match) {
    return null;
  }

  const width = Number(match[1]);
  const height = Number(match[2]);
  return Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0 ? width / height : null;
}

function getGeminiImageAspectRatio(size = "", aspectRatio = "") {
  const normalizedAspectRatio = String(aspectRatio || "").trim();
  if (GEMINI_IMAGE_ASPECT_RATIOS.includes(normalizedAspectRatio)) {
    return normalizedAspectRatio;
  }

  // This channel sends a tier string (`512`/`1K`/`2K`/`4K`) rather than pixels, so `size`
  // usually yields no dimensions here. Fall back to the ratio the user actually picked:
  // without it every unsupported ratio collapsed to `1:1`, turning a requested banner or
  // tall poster into a square while the prompt still asked for the original shape.
  const dimensions = getImageSizeDimensions(size);
  const requestRatio = dimensions ? dimensions.width / dimensions.height : getAspectRatioValue(normalizedAspectRatio);
  if (!requestRatio) {
    return "1:1";
  }

  return GEMINI_IMAGE_ASPECT_RATIOS.reduce((best, candidate) => {
    const [candidateWidth, candidateHeight] = candidate.split(":").map(Number);
    const candidateRatio = candidateWidth / candidateHeight;
    const candidateDistance = Math.abs(Math.log(requestRatio / candidateRatio));
    const bestRatio = best.split(":").map(Number);
    const bestDistance = Math.abs(Math.log(requestRatio / (bestRatio[0] / bestRatio[1])));
    return candidateDistance < bestDistance ? candidate : best;
  }, "1:1");
}

function getGeminiImageSize(size = "") {
  const rawSize = String(size || "").trim();
  if (/^(?:512|1k|2k|4k)$/iu.test(rawSize)) {
    return normalizeModelProtocolImageSize(rawSize);
  }

  const dimensions = getImageSizeDimensions(rawSize);
  if (!dimensions) {
    return getDefaultModelProtocolImageSize();
  }

  const longestSide = Math.max(dimensions.width, dimensions.height);
  if (longestSide <= 1280) {
    return "1K";
  }
  if (longestSide <= 2048) {
    return "2K";
  }
  return "4K";
}

export function createGeminiImageGenerationRequestBody({
  prompt,
  referenceImages = [],
  referenceImageLabels = [],
  size,
  aspectRatio,
  imageModel = "gemini-3.1-flash-image-preview",
}) {
  const images = Array.isArray(referenceImages)
    ? referenceImages.filter(Boolean)
    : referenceImages
      ? [referenceImages]
      : [];
  const labels = Array.isArray(referenceImageLabels) ? referenceImageLabels : [];
  const parts = [{ text: prompt }];

  images.forEach((referenceImage, index) => {
    const label = String(labels[index] || "").trim();
    if (label) {
      parts.push({ text: label });
    }
    parts.push({
      inline_data: {
        mime_type: referenceImage.mimeType || "image/png",
        data: normalizeBase64(referenceImage.base64 || ""),
      },
    });
  });

  return {
    model: imageModel || "gemini-3.1-flash-image-preview",
    contents: [
      {
        role: "user",
        parts,
      },
    ],
    generationConfig: {
      responseModalities: ["TEXT", "IMAGE"],
      imageConfig: {
        aspectRatio: getGeminiImageAspectRatio(size, aspectRatio),
        imageSize: getGeminiImageSize(size),
      },
    },
  };
}

function buildChatCompletionsImageMessages({ prompt, referenceImages = [], referenceImageLabels = [] }) {
  const images = Array.isArray(referenceImages)
    ? referenceImages.filter(Boolean)
    : referenceImages
      ? [referenceImages]
      : [];
  if (!images.length) {
    return [{ role: "user", content: prompt }];
  }

  const labels = Array.isArray(referenceImageLabels) ? referenceImageLabels : [];
  const content = [{ type: "text", text: prompt }];
  images.forEach((referenceImage, index) => {
    const label = String(labels[index] || "").trim();
    if (label) {
      content.push({ type: "text", text: label });
    }
    content.push({
      type: "image_url",
      image_url: {
        url: `data:${referenceImage.mimeType};base64,${referenceImage.base64}`,
      },
    });
  });

  return [{ role: "user", content }];
}

export function createChatCompletionsImageRequestBody({
  prompt,
  referenceImages,
  referenceImageLabels,
  size,
  aspectRatio,
  quality,
  format = "png",
  background = "opaque",
  imageModel = "gpt-image-2",
  requestImageModel = imageModel,
}) {
  return {
    model: requestImageModel || imageModel || "gpt-image-2",
    messages: buildChatCompletionsImageMessages({ prompt, referenceImages, referenceImageLabels }),
    size: normalizePixelImageSize(size, aspectRatio),
    quality: normalizeImageQuality(quality, { imageModel }),
    output_format: format,
    ...(background === "transparent" ? { background: "transparent" } : {}),
    n: 1,
  };
}

function getImageInputFilename(input, fallback) {
  return String(input?.filename || input?.name || fallback).trim() || fallback;
}

function getImageInputMimeType(input, fallback) {
  return String(input?.mimeType || input?.type || fallback).trim() || fallback;
}

function isSupportedByteValue(value) {
  return value instanceof ArrayBuffer || ArrayBuffer.isView(value) || Array.isArray(value);
}

function base64ToUint8Array(base64) {
  const normalized = normalizeBase64(base64 || "");
  if (!normalized) {
    return new Uint8Array();
  }

  if (typeof atob === "function") {
    const binary = atob(normalized);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }

  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(normalized, "base64"));
  }

  throw new Error("Base64 decoding is not available in this runtime.");
}

function getNormalizedImageInputBytes(input) {
  if (isSupportedByteValue(input?.buffer)) {
    return input.buffer;
  }
  if (isSupportedByteValue(input?.bytes)) {
    return input.bytes;
  }
  return base64ToUint8Array(input?.base64);
}

function getByteValueLength(value) {
  if (value instanceof ArrayBuffer) {
    return value.byteLength;
  }
  if (ArrayBuffer.isView(value)) {
    return value.byteLength;
  }
  return Array.isArray(value) ? value.length : 0;
}

// An upload that carries no bytes still looks truthy, and appending it produces a
// zero-byte multipart part that upstream services reject as a missing image. Treat
// those inputs as absent so callers can pick a request shape that actually works.
export function hasUsableImageInputBytes(input) {
  if (!input) {
    return false;
  }

  if (typeof input.arrayBuffer === "function") {
    return typeof input.size === "number" ? input.size > 0 : true;
  }

  if (isSupportedByteValue(input.buffer) || isSupportedByteValue(input.bytes)) {
    return getByteValueLength(isSupportedByteValue(input.buffer) ? input.buffer : input.bytes) > 0;
  }

  return normalizeBase64(input.base64 || "").length > 0;
}

function filterUsableImageInputs(images) {
  return Array.isArray(images) ? images.filter((image) => hasUsableImageInputBytes(image)) : [];
}

// Keeps each usable reference next to the label written for it. Filtering the images
// without filtering the labels shifts label i onto a different part whenever an earlier
// input is dropped, and leaves no way to send one label for a reduced retry.
function pairUsableReferenceImagesWithLabels(images, labels) {
  const labelList = Array.isArray(labels) ? labels : [];
  return (Array.isArray(images) ? images : [])
    .map((image, index) => ({ image, label: String(labelList[index] || "").trim() }))
    .filter((reference) => hasUsableImageInputBytes(reference.image));
}

async function createImageFormDataPart(input, { fallbackFilename, fallbackMimeType }) {
  const filename = getImageInputFilename(input, fallbackFilename);
  const mimeType = getImageInputMimeType(input, fallbackMimeType);

  if (input && typeof input.arrayBuffer === "function") {
    if (input instanceof Blob && input.type) {
      return { blob: input, filename };
    }
    const bytes = await input.arrayBuffer();
    return { blob: new Blob([bytes], { type: mimeType }), filename };
  }

  return {
    blob: new Blob([getNormalizedImageInputBytes(input)], { type: mimeType }),
    filename,
  };
}

async function createImageEditFormData({
  prompt,
  sourceImage,
  sourceImages,
  mask,
  size,
  quality,
  format = "png",
  background = "opaque",
  imageModel = "gpt-image-2",
  requestImageModel = imageModel,
  imageFieldName,
  stream = false,
  imageOptions,
  markup,
}) {
  const formData = new FormData();
  const sources = filterUsableImageInputs(
    Array.isArray(sourceImages) && sourceImages.length > 0 ? sourceImages : [sourceImage],
  );
  if (sources.length === 0) {
    throw new Error("图片编辑请求缺少可用的源图片数据，请重新上传参考图。");
  }
  const advanced = buildImageOptionParameters(imageOptions, { imageModel, format, endpointPath: "images/edits", operation: "edit", mask, markup, referenceCount: sources.length });
  const fieldName = imageFieldName || (sources.length > 1 ? MULTI_IMAGE_FIELD_NAME : SINGLE_IMAGE_FIELD_NAME);

  formData.set("model", requestImageModel || imageModel || "gpt-image-2");
  formData.set("prompt", prompt);
  formData.set("size", isGptImage26(imageModel) ? normalizeGptImage26Size(normalizeImageOptions(imageOptions).size || size) : normalizePixelImageSize(size));
  formData.set("quality", normalizeImageQuality(quality, { imageModel }));
  formData.set("output_format", format);
  for (const [key, value] of Object.entries(advanced)) formData.set(key, String(value));
  if (background === "transparent") {
    formData.set("background", "transparent");
  }
  if (stream) {
    formData.set("stream", "true");
    formData.set("partial_images", String(advanced.partial_images ?? 2));
  }

  for (const [index, source] of sources.entries()) {
    const sourcePart = await createImageFormDataPart(source, {
      fallbackFilename: index === 0 ? "source-image.png" : `source-image-${index + 1}.png`,
      fallbackMimeType: "image/png",
    });
    formData.append(fieldName, sourcePart.blob, sourcePart.filename);
  }

  if (mask) {
    const maskPart = await createImageFormDataPart(mask, {
      fallbackFilename: "mask.png",
      fallbackMimeType: "image/png",
    });
    formData.set("mask", maskPart.blob, maskPart.filename);
  }
  if (markup) {
    const part = await createImageFormDataPart(markup, { fallbackFilename: "markup.png", fallbackMimeType: "image/png" });
    formData.set("markup", part.blob, part.filename);
  }

  return formData;
}

function buildImageEditPromptWithReferenceLabels(prompt, referenceImageLabels = [], extraPromptNote = "") {
  const labels = Array.isArray(referenceImageLabels)
    ? referenceImageLabels.map((label) => String(label || "").trim()).filter(Boolean)
    : [];
  const note = String(extraPromptNote || "").trim();
  if (!labels.length && !note) {
    return prompt;
  }
  return [prompt, labels.join("\n"), note].filter(Boolean).join("\n\n");
}

export function parseSseChunk(chunk) {
  const lines = chunk
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter(Boolean);

  let eventName = "";
  const dataLines = [];

  for (const line of lines) {
    if (line.startsWith(":")) {
      continue;
    }

    if (line.startsWith("event:")) {
      eventName = line.slice("event:".length).trim();
      continue;
    }

    if (line.startsWith("data:")) {
      dataLines.push(line.slice("data:".length).trim());
    }
  }

  return {
    eventName,
    data: dataLines.join("\n"),
  };
}

export function extractImageBase64(eventName, payload) {
  const eventLooksLikeImage =
    /image_generation|image_edit/i.test(eventName || "") ||
    /image_generation|image_edit/i.test(String(payload?.type || ""));

  if (
    eventName === "response.output_item.done" &&
    payload?.item?.type === "image_generation_call" &&
    typeof payload.item.result === "string" &&
    payload.item.result.length > 0
  ) {
    return payload.item.result;
  }

  if (eventLooksLikeImage) {
    const directCandidates = [
      payload?.result,
      payload?.b64_json,
      payload?.image?.b64_json,
      payload?.data?.[0]?.b64_json,
    ];
    const directImage = directCandidates.find((value) => typeof value === "string" && value.length > 0);
    if (directImage) {
      return directImage;
    }
  }

  if (
    payload?.type === "image_generation_call" &&
    typeof payload.result === "string" &&
    payload.result.length > 0
  ) {
    return payload.result;
  }

  if (eventName === "response.completed" && Array.isArray(payload?.response?.output)) {
    const imageItem = payload.response.output.find(
      (item) => item?.type === "image_generation_call" && typeof item.result === "string",
    );

    if (imageItem?.result) {
      return imageItem.result;
    }
  }

  if (Array.isArray(payload?.output)) {
    const imageItem = payload.output.find(
      (item) => item?.type === "image_generation_call" && typeof item.result === "string",
    );

    if (imageItem?.result) {
      return imageItem.result;
    }
  }

  return null;
}

function extractResponseId(eventName, payload) {
  if (/^response\./i.test(String(eventName || ""))) {
    return extractResponseIdFromPayload(payload);
  }

  // Some relays emit a generic SSE `error` event after creating the Responses
  // task. Accept only an explicitly named Responses ID here, never a generic
  // payload.id such as an error/trace identifier.
  if (eventName === "error" || payload?.type === "error") {
    return extractExplicitResponseIdFromPayload(payload);
  }

  return "";
}

function formatUpstreamError(error) {
  if (!error) {
    return "";
  }

  if (typeof error === "string") {
    return error.trim();
  }

  const code = String(error.code || error.type || "").trim();
  const message = String(error.message || error.detail || error.reason || "").trim();
  return [code, message].filter(Boolean).join(" ");
}

function getUpstreamTerminalErrorMessage(eventName, payload) {
  if (/response\.failed$/i.test(eventName)) {
    const detail =
      formatUpstreamError(payload?.response?.error) ||
      formatUpstreamError(payload?.error) ||
      "response.failed";
    return `上游生成失败：${detail}`;
  }

  if (eventName === "error" || payload?.type === "error") {
    const detail = formatUpstreamError(payload?.error) || formatUpstreamError(payload) || "error";
    return `上游生成失败：${detail}`;
  }

  if (/response\.incomplete$/i.test(eventName) || payload?.response?.status === "incomplete") {
    const detail =
      formatUpstreamError(payload?.response?.incomplete_details) ||
      formatUpstreamError(payload?.incomplete_details) ||
      "response.incomplete";
    return `上游生成未完成：${detail}`;
  }

  return "";
}

const TRANSIENT_RESPONSE_ERROR_CODES = new Set([
  "rate_limit_exceeded",
  "rate_limited",
  "temporarily_unavailable",
  "capacity_exceeded",
  "capacity_unavailable",
  "model_overloaded",
  "overloaded",
  "server_busy",
  "upstream_timeout",
]);

const NON_RECOVERABLE_RESPONSE_ERROR_CODES = new Set([
  "invalid_api_key",
  "invalid_authentication",
  "account_deactivated",
  "invalid_prompt",
  "invalid_request_error",
  "invalid_value",
  "content_policy_violation",
  "safety_violation",
  "unsupported_parameter",
]);

const ACCOUNT_QUOTA_RESPONSE_ERROR_CODES = new Set([
  "insufficient_quota",
  "quota_exceeded",
  "billing_hard_limit_reached",
  "billing_not_active",
  "credit_balance_exhausted",
]);

const TRANSIENT_RESPONSE_ERROR_TEXT = /temporar(?:y|ily)|capacity|try again|retry|overloaded|\bbusy\b|no available channel|rate limit|too many requests|暂时|稍后|重试|容量|繁忙/iu;
const TRANSIENT_CAPACITY_RESPONSE_TEXT = /temporar(?:y|ily)|capacity|overloaded|\bbusy\b|no available channel|model pool|pool.*(?:full|busy|saturat)|暂时|稍后|容量|繁忙|饱和/iu;
const PERMANENT_QUOTA_RESPONSE_TEXT = /quota|billing|balance|credit|payment|spend|usage limit|充值|余额|账单|额度/iu;
const PERMANENT_AUTH_RESPONSE_TEXT = /api[\s_-]*key|auth(?:entication|orization)?|credential|token|permission|forbidden|access denied|unauthori[sz]ed|密钥|认证|鉴权|权限|未授权/iu;

function getUpstreamFailureErrorPayload(payload) {
  return (
    payload?.response?.error ||
    payload?.error ||
    payload?.response?.incomplete_details ||
    payload?.incomplete_details ||
    null
  );
}

function getUpstreamFailureCode(payload) {
  const errorPayload = getUpstreamFailureErrorPayload(payload);
  return String(errorPayload?.code || errorPayload?.type || "").trim().toLowerCase();
}

function getUpstreamFailureText(payload) {
  const errorPayload = getUpstreamFailureErrorPayload(payload);
  return formatUpstreamError(errorPayload);
}

function getUpstreamFailureMessage(payload) {
  const errorPayload = getUpstreamFailureErrorPayload(payload);
  return String(errorPayload?.message || errorPayload?.detail || errorPayload?.reason || "").trim();
}

function getUpstreamFailureStatus(payload, fallbackStatus = 0) {
  const errorPayload = getUpstreamFailureErrorPayload(payload);
  const candidates = [
    errorPayload?.status,
    errorPayload?.status_code,
    errorPayload?.http_status,
    payload?.status,
    payload?.status_code,
    payload?.http_status,
    payload?.response?.status_code,
    fallbackStatus,
  ];

  for (const candidate of candidates) {
    const status = Number(candidate);
    if (Number.isInteger(status) && status >= 100 && status <= 599) {
      return status;
    }
  }

  return 0;
}

// A response ID proves that the relay created an upstream task, but it does not
// prove that a 402 means temporary capacity. Keep this classifier narrow: a real
// balance/authentication failure must still surface immediately, while a relay
// overload is allowed to enter the GET-only recovery path.
function isRecoverableResponseFailure(payload, fallbackStatus = 0) {
  const code = getUpstreamFailureCode(payload);
  const text = getUpstreamFailureText(payload);
  const message = getUpstreamFailureMessage(payload);
  const status = getUpstreamFailureStatus(payload, fallbackStatus);

  // A relay can reuse a transient error code, but it must never make an
  // authentication failure or a real account/billing failure look like a live
  // task. Check the status and human-readable error before the code whitelist.
  if (
    status === 401 ||
    status === 403 ||
    NON_RECOVERABLE_RESPONSE_ERROR_CODES.has(code) ||
    PERMANENT_QUOTA_RESPONSE_TEXT.test(message) ||
    PERMANENT_AUTH_RESPONSE_TEXT.test(message)
  ) {
    return false;
  }

  if (TRANSIENT_RESPONSE_ERROR_CODES.has(code)) {
    return true;
  }

  const transientText = TRANSIENT_RESPONSE_ERROR_TEXT.test(text);
  if (ACCOUNT_QUOTA_RESPONSE_ERROR_CODES.has(code)) {
    // Relay capacity errors often reuse `insufficient_quota`, but a real quota
    // or billing message must never be treated as a live task. Require an
    // explicit capacity signal and inspect the human message without the code
    // itself, so `insufficient_quota` does not veto its own relay fallback.
    return TRANSIENT_CAPACITY_RESPONSE_TEXT.test(message) && !PERMANENT_QUOTA_RESPONSE_TEXT.test(message);
  }

  if (!transientText) {
    return false;
  }

  return status === 0 || status === 402 || status === 408 || status === 409 || status === 425 || status === 429 || (status >= 500 && status <= 599);
}

function firstResponseId(candidates = []) {
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }

  return "";
}

function extractExplicitResponseIdFromPayload(payload) {
  const candidates = [
    payload?.response?.id,
    payload?.response_id,
    payload?.responseId,
    payload?.data?.response?.id,
    payload?.data?.response_id,
    payload?.data?.responseId,
    payload?.result?.response?.id,
    payload?.result?.response_id,
    payload?.result?.responseId,
    payload?.error?.response?.id,
    payload?.error?.response_id,
    payload?.error?.responseId,
  ];

  return firstResponseId(candidates);
}

function extractResponseIdFromPayload(payload) {
  return firstResponseId([
    extractExplicitResponseIdFromPayload(payload),
    payload?.id,
    payload?.data?.id,
    payload?.result?.id,
  ]);
}

function getRecoverableHttpResponseFailure({ status, body } = {}) {
  let payload;
  try {
    payload = JSON.parse(String(body || ""));
  } catch {
    return null;
  }

  if (!payload || typeof payload !== "object") {
    return null;
  }

  const responseId = extractResponseIdFromPayload(payload);
  return responseId && isRecoverableResponseFailure(payload, status)
    ? { responseId, payload }
    : null;
}

function getUpstreamTerminalError(eventName, payload) {
  const message = getUpstreamTerminalErrorMessage(eventName, payload);
  if (!message) {
    return null;
  }

  const error = new Error(message);
  error.upstreamTerminalError = true;
  error.upstreamEventName = eventName;
  error.upstreamErrorCode = String(
    payload?.response?.error?.code ||
      payload?.error?.code ||
      payload?.response?.incomplete_details?.reason ||
      payload?.incomplete_details?.reason ||
      "",
  ).trim();
  error.upstreamErrorStatus = getUpstreamFailureStatus(payload);
  return error;
}

function makeDataUrl(base64, mimeType) {
  return `data:${mimeType};base64,${normalizeBase64(base64)}`;
}

async function emitEvent(onEvent, event) {
  if (typeof onEvent === "function") {
    await onEvent(event);
  }
}

export function formatStatusHeartbeatMessage(stage, intervalMs = 0) {
  const normalizedStage = String(stage || "").trim();
  const normalizedMs = Number(intervalMs || 0);
  const intervalLabel = Number.isFinite(normalizedMs) && normalizedMs >= 1000
    ? `（${Math.max(1, Math.round(normalizedMs / 1000))} 秒）`
    : "";
  const detail = normalizedStage === "waiting_final"
    ? "仍在等待最终图，请保持页面打开"
    : "上游服务仍在处理，请保持页面打开";

  return `heartbeat${intervalLabel}：${detail}`;
}

async function waitWithStatusHeartbeat(promise, { onEvent, intervalMs, message, stage = "waiting_upstream", signal } = {}) {
  const normalizedInterval = Number(intervalMs || 0);
  if (!Number.isFinite(normalizedInterval) || normalizedInterval <= 0) {
    return awaitWithAbort(promise, signal);
  }

  const timer = setInterval(() => {
    void emitEvent(onEvent, {
      type: "status",
      stage,
      message: message || formatStatusHeartbeatMessage(stage, normalizedInterval),
    }).catch(() => {});
  }, normalizedInterval);

  try {
    return await awaitWithAbort(promise, signal);
  } finally {
    clearInterval(timer);
  }
}

function wait(ms, { signal } = {}) {
  const normalizedMs = Math.max(0, Number(ms) || 0);
  if (normalizedMs === 0) {
    throwIfAborted(signal);
    return Promise.resolve();
  }

  if (!signal || typeof signal.addEventListener !== "function") {
    return new Promise((resolve) => {
      setTimeout(resolve, normalizedMs);
    });
  }

  if (signal.aborted) {
    return Promise.reject(createAbortError(signal.reason));
  }

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup();
      resolve();
    }, normalizedMs);
    const onAbort = () => {
      cleanup();
      reject(createAbortError(signal.reason));
    };
    const cleanup = () => {
      clearTimeout(timeout);
      signal.removeEventListener?.("abort", onAbort);
    };

    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) {
      onAbort();
    }
  });
}

function extractImageResultMetadata(payload = {}) {
  const response = payload.response || payload;
  const image = payload.item?.type === "image_generation_call" ? payload.item : response.output?.find?.((item) => item.type === "image_generation_call");
  const details = image || response;
  return {
    ...(response.usage ? { usage: response.usage } : {}),
    ...(details.svg_usage ? { svgUsage: details.svg_usage } : {}),
    ...(details.quality ? { actualQuality: details.quality } : {}),
    ...(details.size ? { actualSize: details.size } : {}),
  };
}

export async function consumeResponsesSse(
  stream,
  {
    onEvent,
    statusHeartbeatMs = 0,
    statusHeartbeatStage = "waiting_final",
    statusHeartbeatMessage,
    onResponseId,
    signal,
  } = {},
) {
  throwIfAborted(signal);
  const reader = stream.getReader();
  const stopReaderCancellation = cancelReaderWhenAborted(reader, signal);
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let streamDrained = false;
  let responseCompleted = false;
  let finalImageBase64 = "";
  let responseId = "";
  let originalResponseRecoveryOnly = false;
  const responseMetadata = {};
  const partialImages = [];
  const events = [];
  const heartbeatInterval = Number(statusHeartbeatMs || 0);
  const heartbeatTimer =
    Number.isFinite(heartbeatInterval) && heartbeatInterval > 0
      ? setInterval(() => {
          void emitEvent(onEvent, {
            type: "status",
            stage: statusHeartbeatStage,
            message: statusHeartbeatMessage || formatStatusHeartbeatMessage(statusHeartbeatStage, heartbeatInterval),
          }).catch(() => {});
        }, heartbeatInterval)
      : 0;

  function enrichAbortError(error) {
    const abortError = error?.name === "AbortError"
      ? error
      : createAbortError(signal?.reason, error instanceof Error ? error.message : undefined);
    if (responseId) {
      abortError.responseId = responseId;
    }
    // A local deadline can win the race with the next reader.read() after an image
    // event was already parsed. Keep that completed work available to the caller
    // without changing the semantics of an ordinary caller-initiated abort.
    if (finalImageBase64 || partialImages.length > 0) {
      abortError.bufferedResponsesSseResult = {
        finalImageBase64,
        partialImages: [...partialImages],
        responseCompleted,
        events: [...events],
        responseId,
        ...(originalResponseRecoveryOnly ? { originalResponseRecoveryOnly: true } : {}),
      };
    }
    const abortCode = String(signal?.reason?.code || abortError?.cause?.code || "").trim();
    if (abortCode) {
      abortError.abortCode = abortCode;
    }
    return abortError;
  }

  async function processChunk(chunk) {
    const { eventName, data } = parseSseChunk(chunk);
    if (!data) {
      return false;
    }

    if (data === "[DONE]") {
      return true;
    }

    const payload = JSON.parse(data);
    Object.assign(responseMetadata, extractImageResultMetadata(payload));
    const resolvedEventName = eventName || payload?.type || "unknown";
    events.push(resolvedEventName);
    const extractedResponseId = extractResponseId(resolvedEventName, payload);
    if (!responseId && extractedResponseId) {
      responseId = extractedResponseId;
      await onResponseId?.(responseId);
    }

    const terminalError = getUpstreamTerminalError(resolvedEventName, payload);
    if (terminalError) {
      // Some proxy endpoints append a late response.failed after the final image.
      // Once we have the image, keep the success path and ignore the tail failure.
      if (finalImageBase64) {
        return false;
      }

      if (responseId && isRecoverableResponseFailure(payload)) {
        // The relay may have created the task before reporting a temporary
        // capacity/rate-limit failure. Preserve the ID and let the caller poll
        // that task; a second POST would create duplicate upstream work.
        originalResponseRecoveryOnly = true;
        return true;
      }

      throw terminalError;
    }

    const partialImageBase64 =
      typeof payload.partial_image_b64 === "string"
        ? payload.partial_image_b64
        : /partial/i.test(resolvedEventName) && typeof payload.b64_json === "string"
          ? payload.b64_json
          : "";

    if (partialImageBase64) {
      partialImages.push(partialImageBase64);
      await emitEvent(onEvent, {
        type: "partial_image",
        base64: partialImageBase64,
        dataUrl: makeDataUrl(partialImageBase64, "image/png"),
      });
    }

    const maybeFinal = extractImageBase64(resolvedEventName, payload);
    let finalImageReceived = false;
    if (maybeFinal && maybeFinal !== finalImageBase64) {
      finalImageBase64 = maybeFinal;
      await emitEvent(onEvent, {
        type: "final_image",
        base64: maybeFinal,
      });
      finalImageReceived = true;
    }

    // Providers announce `image_generation_call.completed` when the RENDER finishes,
    // not when the bytes ship: measured live, that event landed at 28s and the image
    // followed at 190s on a separate `output_item.done`. Treating the announcement as
    // completion stopped the client's timer early (the "0 duration" symptom) and
    // claimed done while nothing had been delivered. Gate the tool-scoped events on
    // actually holding an image. Once those bytes arrive, return immediately instead
    // of waiting for a relay to close its SSE socket. `response.completed` stays
    // unconditional for streams that end without an image, so the recovery ladder can
    // still decide what to do.
    const isToolCompletionAnnouncement =
      /^(response\.)?image_generation.*completed$/i.test(resolvedEventName) ||
      /^image_edit.*completed$/i.test(resolvedEventName);

    if (
      !responseCompleted &&
      (finalImageReceived ||
        (isToolCompletionAnnouncement && finalImageBase64) ||
        resolvedEventName === "response.completed")
    ) {
      responseCompleted = true;
      await emitEvent(onEvent, {
        type: "complete",
      });
    }

    return finalImageReceived;
  }

  try {
    while (true) {
      let readResult;
      try {
        readResult = await awaitWithAbort(Promise.resolve().then(() => reader.read()), signal);
      } catch (error) {
        if (signal?.aborted) {
          throw createAbortError(signal.reason, error instanceof Error ? error.message : undefined);
        }

        const retryableReadError = isRetryableStreamReadError(error);
        const canUseBufferedResult = finalImageBase64 && retryableReadError;

        if (canUseBufferedResult) {
          return {
            finalImageBase64,
            partialImages,
            ...responseMetadata,
            responseCompleted,
            events,
            responseId,
            ...(originalResponseRecoveryOnly ? { originalResponseRecoveryOnly: true } : {}),
          };
        }

        if (retryableReadError) {
          return {
            finalImageBase64,
            partialImages,
            ...responseMetadata,
            responseCompleted,
            events,
            responseId,
            streamInterrupted: true,
            streamErrorMessage: error.message,
            ...(originalResponseRecoveryOnly ? { originalResponseRecoveryOnly: true } : {}),
          };
        }

        throw error;
      }

      const { done, value } = readResult;
      if (done) {
        streamDrained = true;
        if (buffer.trim()) {
          // A chunk that only exists because the upstream stream ended mid-event is a
          // truncated payload, not malformed protocol. Parsing it raises a raw JSON
          // syntax error that escapes the recovery ladder entirely, so the caller
          // never gets to poll the original task or retry. Treat it as an
          // interruption and keep whatever images already arrived. Complete events
          // still surface real parse failures from the loop below.
          let trailingResult;
          try {
            trailingResult = { shouldStop: await processChunk(buffer) };
          } catch (error) {
            if (error instanceof SyntaxError) {
              trailingResult = { truncated: true, message: error.message };
            } else {
              throw error;
            }
          }

          if (trailingResult.truncated) {
            // An image received before the tail was cut is a complete result; the
            // dropped tail is trailing noise, so keep the success path.
            if (finalImageBase64) {
              return {
                finalImageBase64,
                partialImages,
                ...responseMetadata,
                responseCompleted,
                events,
                responseId,
                ...(originalResponseRecoveryOnly ? { originalResponseRecoveryOnly: true } : {}),
              };
            }

              return {
                finalImageBase64,
                partialImages,
                ...responseMetadata,
                responseCompleted,
                events,
                responseId,
                streamInterrupted: true,
                streamErrorMessage: TRUNCATED_UPSTREAM_STREAM_MESSAGE,
                ...(originalResponseRecoveryOnly ? { originalResponseRecoveryOnly: true } : {}),
              };
          }

          if (trailingResult.shouldStop) {
            return {
              finalImageBase64,
              partialImages,
              ...responseMetadata,
              responseCompleted,
              events,
              responseId,
              ...(originalResponseRecoveryOnly ? { originalResponseRecoveryOnly: true } : {}),
            };
          }
        }
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      const chunks = buffer.split(/\r?\n\r?\n/);
      buffer = chunks.pop() ?? "";

      for (const chunk of chunks) {
        const shouldStop = await processChunk(chunk);
        if (shouldStop) {
          return {
            finalImageBase64,
              partialImages,
              ...responseMetadata,
              responseCompleted,
              events,
              responseId,
              ...(originalResponseRecoveryOnly ? { originalResponseRecoveryOnly: true } : {}),
            };
        }
      }
    }
  } catch (error) {
    if (error?.name === "AbortError") {
      throw enrichAbortError(error);
    }
    throw error;
  } finally {
    stopReaderCancellation();
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
    }
    // Abandoning the stream early -- a terminal upstream error, an onEvent
    // rejection such as image validation, a [DONE] sentinel, or a buffered-image
    // recovery -- leaves the upstream socket open until the provider closes it.
    // Release it here; the abort path already cancels and cancelling twice is safe.
    if (!streamDrained) {
      void Promise.resolve()
        .then(() => reader.cancel())
        .catch(() => {});
    }
  }

  return {
    finalImageBase64,
    partialImages,
    ...responseMetadata,
    responseCompleted,
    events,
    responseId,
    ...(originalResponseRecoveryOnly ? { originalResponseRecoveryOnly: true } : {}),
  };
}

async function readJsonResponse(response, { signal } = {}) {
  const text = await readResponseText(response, signal);
  if (!text.trim()) {
    return {};
  }

  return JSON.parse(text);
}

async function readFinalImageFromJsonResponse(response, { signal } = {}) {
  const payload = await readJsonResponse(response, { signal });
  return (
    extractImageBase64("response.completed", { response: payload?.response || payload }) ||
    extractImageBase64(String(payload?.type || ""), payload)
  );
}

function getRetrievedResponsePayload(payload) {
  return payload?.response && typeof payload.response === "object" ? payload.response : payload;
}

function getRetrievedResponseStatus(payload) {
  const responsePayload = getRetrievedResponsePayload(payload);
  return String(responsePayload?.status || payload?.status || "").trim().toLowerCase();
}

function getRetrievedResponseImage(payload) {
  const responsePayload = getRetrievedResponsePayload(payload);
  return (
    extractImageBase64("response.completed", { response: responsePayload }) ||
    extractImageBase64(String(responsePayload?.type || payload?.type || "response.completed"), responsePayload)
  );
}

// A retry re-POSTs a billable generation, so it is only allowed when the original
// task's fate is genuinely unknown. Anything the provider told us about the task
// -- still running, already failed, bad credentials, unparseable reply -- is
// evidence, and a second request would either duplicate live work or fail again.
function canRetryUnknownResult(recoveryResult = {}) {
  if (recoveryResult.kind === "in_progress" || recoveryResult.reason === "poll_timeout") {
    return false;
  }

  return recoveryResult.kind !== "failed"
    && recoveryResult.kind !== "auth_error"
    && recoveryResult.kind !== "invalid_response";
}

function classifyResponseRecoveryHttpStatus(status) {
  const numericStatus = Number(status);
  if (numericStatus === 401 || numericStatus === 403) {
    return "auth_error";
  }
  if (numericStatus === 408 || numericStatus === 429 || (numericStatus >= 500 && numericStatus <= 599)) {
    return "transient_error";
  }
  if (numericStatus === 404 || numericStatus === 405 || numericStatus === 410 || numericStatus === 501) {
    return "unavailable";
  }
  return "unavailable";
}

async function retrieveOriginalResponseOnce({ endpoint, apiKey, responseId, fetchImpl, signal }) {
  const retrievalEndpoint = `${endpoint}/${encodeURIComponent(responseId)}`;
  let response;
  try {
    response = await fetchWithAbort(fetchImpl, retrievalEndpoint, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
    }, signal);
  } catch (error) {
    if (signal?.aborted) {
      throw createAbortError(signal.reason, error instanceof Error ? error.message : undefined);
    }

    // This message is appended verbatim to the caller's "结果未知" error, so a bare
    // `fetch failed` there is indistinguishable from the POST having failed. Name
    // the hop and keep the real transport reason.
    const detail = formatFetchFailureDetail(error);
    return {
      kind: "transient_error",
      message: detail ? `原 Responses 任务回查连接失败：${detail}` : "原 Responses 任务回查连接失败。",
    };
  }

  let body = {};
  try {
    body = await readJsonResponse(response, { signal });
  } catch (error) {
    if (signal?.aborted) {
      throw createAbortError(signal.reason, error instanceof Error ? error.message : undefined);
    }

    // An unparseable body on an error status is really that status: a 404 HTML
    // page means the task is not retrievable, not that the reply was ambiguous.
    // Reserve invalid_response for a success status we could not read, where the
    // original task may still be running.
    return {
      kind: response.ok ? "invalid_response" : classifyResponseRecoveryHttpStatus(response.status),
      status: response.status,
      message: error instanceof Error ? error.message : String(error),
    };
  }

  if (!response.ok) {
    return {
      kind: classifyResponseRecoveryHttpStatus(response.status),
      status: response.status,
      message: formatHttpErrorMessage({
        label: "原 Responses 任务回查失败",
        status: response.status,
        body: JSON.stringify(body),
      }),
    };
  }

  const finalImageBase64 = getRetrievedResponseImage(body);
  if (finalImageBase64) {
    return {
      kind: "completed",
      status: getRetrievedResponseStatus(body) || "completed",
      finalImageBase64,
    };
  }

  const status = getRetrievedResponseStatus(body);
  if (["queued", "in_progress", "generating", "running", "processing"].includes(status)) {
    return { kind: "in_progress", status };
  }

  if (["failed", "incomplete", "cancelled", "canceled", "error"].includes(status)) {
    return { kind: "failed", status };
  }

  return {
    kind: "unavailable",
    status,
    message: "回查响应缺少可用的最终图片或明确状态",
  };
}

export async function recoverOriginalResponse({
  endpoint,
  apiKey,
  responseId,
  fetchImpl = upstreamStreamFetch,
  onEvent,
  maxPolls = DEFAULT_RESPONSE_RECOVERY_MAX_POLLS,
  pollDelayMs = DEFAULT_RESPONSE_RECOVERY_POLL_DELAY_MS,
  statusHeartbeatMs = 0,
  signal,
  timeoutMs,
} = {}) {
  const abortScope = createRequestAbortScope({ signal, timeoutMs });
  const requestSignal = abortScope.signal;
  try {
    throwIfAborted(requestSignal);
    const normalizedResponseId = String(responseId || "").trim();
    if (!normalizedResponseId) {
      return { kind: "unavailable", reason: "missing_response_id" };
    }

    const pollLimit = Math.max(1, Math.floor(Number(maxPolls) || 0));
    const normalizedPollDelayMs = Math.max(0, Number(pollDelayMs) || 0);
    let lastResult = { kind: "unavailable", reason: "not_checked" };

    await emitEvent(onEvent, {
      type: "status",
      stage: "recovering_original",
      message: "流式连接已中断，正在优先回查原任务结果",
    });

    for (let attempt = 0; attempt < pollLimit; attempt += 1) {
      lastResult = await waitWithStatusHeartbeat(
        retrieveOriginalResponseOnce({ endpoint, apiKey, responseId: normalizedResponseId, fetchImpl, signal: requestSignal }),
        {
          onEvent,
          intervalMs: statusHeartbeatMs,
          message: formatStatusHeartbeatMessage("waiting_final", statusHeartbeatMs),
          stage: "recovering_original",
          signal: requestSignal,
        },
      );

      if (lastResult.kind === "completed" || lastResult.kind === "failed" || lastResult.kind === "unavailable" || lastResult.kind === "auth_error" || lastResult.kind === "invalid_response") {
        return lastResult;
      }

      if (attempt + 1 >= pollLimit) {
        break;
      }

      await emitEvent(onEvent, {
        type: "status",
        stage: "waiting_original",
        message: "原任务仍在处理，正在等待原结果",
      });
      await wait(normalizedPollDelayMs, { signal: requestSignal });
    }

    return {
      ...lastResult,
      kind: lastResult.kind === "transient_error" ? "unavailable" : lastResult.kind,
      reason: lastResult.kind === "in_progress" ? "poll_timeout" : lastResult.reason,
    };
  } catch (error) {
    // A recovery window ending means the original task is still not confirmed. It
    // is different from a caller abort: the caller may record this state and block
    // a duplicate POST, while a disconnected client must stop immediately.
    if (abortScope.didTimeout() && error?.name === "AbortError") {
      return { kind: "in_progress", reason: "recovery_window_expired" };
    }
    throw error;
  } finally {
    abortScope.dispose();
  }
}

function firstPayloadString(values = []) {
  return values.find((value) => typeof value === "string" && value.trim().length > 0)?.trim() || "";
}

function isHttpUrl(value) {
  return /^https?:\/\//i.test(String(value || "").trim());
}

function getChatCompletionMessage(payload) {
  return Array.isArray(payload?.choices) ? payload.choices[0]?.message || null : null;
}

function getChatCompletionContentText(message) {
  const content = message?.content;
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") {
          return part;
        }
        return firstPayloadString([part?.text, part?.image_url?.url, part?.url, part?.b64_json, part?.base64]);
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function extractBase64FromText(value) {
  const text = String(value || "");
  const dataUrlMatch = text.match(/data:image\/[a-zA-Z0-9+.-]+;base64,([a-zA-Z0-9+/=._-]+)/);
  if (dataUrlMatch) {
    return normalizeBase64(dataUrlMatch[1]);
  }
  return "";
}

function extractHttpUrlFromText(value) {
  const text = String(value || "");
  const markdownMatch = text.match(/!\[[^\]]*]\((https?:\/\/[^)\s]+)\)/i);
  if (markdownMatch) {
    return markdownMatch[1];
  }
  const plainMatch = text.match(/https?:\/\/[^\s)"']+/i);
  return plainMatch?.[0] || "";
}

function getGeminiCandidateParts(payload) {
  const candidates = Array.isArray(payload?.candidates)
    ? payload.candidates
    : Array.isArray(payload?.response?.candidates)
      ? payload.response.candidates
      : [];

  return candidates.flatMap((candidate) => {
    if (Array.isArray(candidate?.content?.parts)) {
      return candidate.content.parts;
    }
    if (Array.isArray(candidate?.parts)) {
      return candidate.parts;
    }
    return [];
  });
}

function extractGeminiInlineImageBase64(payload) {
  const parts = getGeminiCandidateParts(payload);
  for (const part of parts) {
    const inlineData = part?.inlineData || part?.inline_data;
    const mimeType = String(inlineData?.mimeType || inlineData?.mime_type || "").toLowerCase();
    const data = firstPayloadString([inlineData?.data, inlineData?.base64]);
    if (data && (!mimeType || mimeType.startsWith("image/"))) {
      return normalizeBase64(data);
    }
  }
  return "";
}

function extractDirectImageBase64(payload) {
  const output = Array.isArray(payload?.output) ? payload.output[0] : null;
  const image = Array.isArray(payload?.images) ? payload.images[0] : payload?.image;
  const data = Array.isArray(payload?.data) ? payload.data[0] : null;
  const item = payload?.item && typeof payload.item === "object" ? payload.item : null;
  const chatMessage = getChatCompletionMessage(payload);
  const chatContentText = getChatCompletionContentText(chatMessage);
  const candidate = firstPayloadString([
    payload?.b64_json,
    payload?.base64,
    payload?.partial_image_b64,
    payload?.result,
    item?.result,
    item?.b64_json,
    item?.base64,
    typeof output === "string" ? output : output?.b64_json,
    output?.base64,
    output?.result,
    image?.b64_json,
    image?.base64,
    data?.b64_json,
    data?.base64,
    data?.partial_image_b64,
    data?.result,
    chatMessage?.b64_json,
    chatMessage?.base64,
    extractBase64FromText(chatContentText),
    extractGeminiInlineImageBase64(payload),
  ]);

  if (!candidate || isHttpUrl(candidate)) {
    return "";
  }

  return normalizeBase64(candidate);
}

function extractDirectImageUrl(payload) {
  const output = Array.isArray(payload?.output) ? payload.output[0] : null;
  const image = Array.isArray(payload?.images) ? payload.images[0] : payload?.image;
  const data = Array.isArray(payload?.data) ? payload.data[0] : null;
  const item = payload?.item && typeof payload.item === "object" ? payload.item : null;
  const chatMessage = getChatCompletionMessage(payload);
  const chatContentText = getChatCompletionContentText(chatMessage);
  const candidate = firstPayloadString([
    payload?.url,
    isHttpUrl(payload?.result) ? payload.result : "",
    item?.url,
    isHttpUrl(item?.result) ? item.result : "",
    typeof output === "string" && isHttpUrl(output) ? output : "",
    output?.url,
    image?.url,
    data?.url,
    chatMessage?.url,
    extractHttpUrlFromText(chatContentText),
  ]);
  return isHttpUrl(candidate) ? candidate : "";
}

function arrayBufferToBase64(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    const chunk = bytes.subarray(index, index + chunkSize);
    binary += String.fromCharCode(...chunk);
  }

  if (typeof btoa === "function") {
    return btoa(binary);
  }

  return Buffer.from(bytes).toString("base64");
}

async function fetchImageUrlAsBase64(url, fetchImpl, signal) {
  const response = await fetchWithAbort(fetchImpl, url, {
    method: "GET",
    headers: {
      Accept: "image/*",
    },
  }, signal);

  if (!response.ok) {
    throw new Error(
      formatHttpErrorMessage({
        label: "Direct image URL fetch failed",
        status: response.status,
        body: await readResponseText(response, signal),
      }),
    );
  }

  return arrayBufferToBase64(await readResponseArrayBuffer(response, signal));
}

async function readDirectFinalImageFromJsonResponse(response, fetchImpl, signal) {
  const payload = await readJsonResponse(response, { signal });
  if (payload?.error) {
    throw new Error(formatUpstreamError(payload.error) || "Direct image generation failed.");
  }

  return extractDirectFinalImageFromPayload(payload, fetchImpl, signal);
}

async function extractDirectFinalImageFromPayload(payload, fetchImpl, signal) {
  const base64 = extractDirectImageBase64(payload);
  if (base64) {
    return base64;
  }

  const imageUrl = extractDirectImageUrl(payload);
  if (imageUrl) {
    return fetchImageUrlAsBase64(imageUrl, fetchImpl, signal);
  }

  return "";
}

// `response.ok` is not a reliable success signal for OpenAI-compatible relays: several
// answer a refusal with HTTP 200 and an `error` object. Read the body once, keep the
// parsed payload for image extraction, and classify on status *and* payload shape.
async function readDirectImagesSseResponse(response, signal, onEvent, outputFormat = "png") {
  if (!response.body || typeof response.body.getReader !== "function") {
    return {
      finalPayload: null,
      errorPayload: null,
      errorMessage: "",
      bodyText: "",
      receivedEvent: false,
      sseDetected: false,
    };
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let bodyText = "";
  let finalPayload = null;
  let errorPayload = null;
  let errorMessage = "";
  let receivedEvent = false;
  let sseDetected = false;

  const appendBodyText = (value) => {
    if (bodyText.length >= 20000) return;
    bodyText += String(value || "").slice(0, 20000 - bodyText.length);
  };

  const processPayload = async (eventName, payload) => {
    receivedEvent = true;
    const resolvedEventName = eventName || payload?.upstream_event_type || payload?.type || payload?.event || "";
    const upstreamError = payload?.error || payload?.response?.error;
    if (upstreamError || payload?.type === "error" || /(^|[.])(error|failed)$/i.test(resolvedEventName)) {
      errorPayload = upstreamError || payload;
      errorMessage = formatUpstreamError(upstreamError) || String(payload?.message || "Direct image stream failed.");
      return true;
    }

    const imageBase64 = extractDirectImageBase64(payload);
    const imageUrl = extractDirectImageUrl(payload);
    const firstDataItem = Array.isArray(payload?.data) ? payload.data[0] : null;
    const isPartialImage =
      /partial_image/i.test(resolvedEventName) ||
      Number.isInteger(payload?.partial_image_index) ||
      Number.isInteger(firstDataItem?.partial_image_index) ||
      typeof payload?.partial_image_b64 === "string" ||
      typeof firstDataItem?.partial_image_b64 === "string";
    const partial = isPartialImage ? imageBase64 : "";
    if (partial) {
      const format = String(payload?.output_format || outputFormat || "png").trim().toLowerCase();
      const mimeType = format === "jpg" ? "image/jpeg" : `image/${format}`;
      await emitEvent(onEvent, { type: "partial_image", base64: partial, dataUrl: makeDataUrl(partial, mimeType) });
    }
    const isCompletedImage =
      /(?:image_generation|image_edit).*completed/i.test(resolvedEventName) ||
      (!isPartialImage && Boolean(imageBase64 || imageUrl));
    if (isCompletedImage && (imageBase64 || imageUrl)) {
      finalPayload = payload;
      return true;
    }
    return false;
  };

  const processChunk = async (chunk) => {
    const { eventName, data } = parseSseChunk(chunk);
    const rawChunk = String(chunk || "").trim();
    if (/(^|\r?\n)\s*(?:event|data|id|retry):/i.test(rawChunk)) {
      sseDetected = true;
    }

    const payloadEntries = [];
    if (data) {
      if (data === "[DONE]") return true;
      try {
        payloadEntries.push(JSON.parse(data));
      } catch (_error) {
        // Some relays omit the blank line between events. Parse each data line as
        // an independent JSON payload before giving up on the chunk as text.
        for (const line of data.split(/\r?\n/).map((value) => value.trim()).filter(Boolean)) {
          try {
            payloadEntries.push(JSON.parse(line));
          } catch (_lineError) {
            // Ignore comments and non-JSON keepalive lines.
          }
        }
      }
    } else if (rawChunk && !sseDetected) {
      try {
        payloadEntries.push(JSON.parse(rawChunk));
      } catch (_error) {
        return false;
      }
    }

    for (const payload of payloadEntries) {
      if (await processPayload(eventName, payload)) return true;
    }
    return false;
  };

  try {
    while (true) {
      const { done, value } = await awaitWithAbort(reader.read(), signal);
      if (done) {
        buffer += decoder.decode();
        break;
      }
      const textChunk = decoder.decode(value, { stream: true });
      appendBodyText(textChunk);
      buffer += textChunk;
      const chunks = buffer.split(/\r?\n\r?\n/);
      buffer = chunks.pop() || "";
      for (const chunk of chunks) {
        if (await processChunk(chunk)) {
          return { finalPayload, errorPayload, errorMessage, bodyText, receivedEvent, sseDetected };
        }
      }
    }
    if (buffer.trim()) await processChunk(buffer);
    return { finalPayload, errorPayload, errorMessage, bodyText, receivedEvent, sseDetected };
  } finally {
    void reader.cancel().catch(() => {});
  }
}

async function readDirectImageAttemptOutcome(response, signal, { streamRequested = false, onEvent, outputFormat = "png" } = {}) {
  const contentType = String(response.headers?.get?.("content-type") || "").toLowerCase();
  const streamed = streamRequested && response.body && typeof response.body.getReader === "function"
    ? await readDirectImagesSseResponse(response, signal, onEvent, outputFormat)
    : null;
  if (response.ok && !streamed?.errorPayload) {
    await emitEvent(onEvent, {
      type: "status",
      stage: "waiting_final",
      message: streamed ? "正在获取最终图片" : "上游已响应，正在接收图片",
    });
  }
  if (streamed) {
    return {
      ok: response.ok && !streamed.errorPayload,
      status: response.status,
      bodyText: streamed.bodyText || streamed.errorMessage,
      payload: streamed.finalPayload,
      hasErrorPayload: Boolean(streamed.errorPayload),
      errorMessage: streamed.errorMessage,
      streamStarted: contentType.includes("text/event-stream") || streamed.sseDetected,
    };
  }
  let bodyText;
  try {
    bodyText = await readResponseText(response, signal);
  } catch (error) {
    if (!response.ok || signal?.aborted || error?.name === "AbortError") throw error;
    const detail = formatFetchFailureDetail(error);
    throw new Error(
      `上游已响应（HTTP ${response.status}），图片回传中断${detail ? `：${detail}` : ""}。请先核对上游记录，避免重复扣费。`,
      { cause: error },
    );
  }
  let payload = null;
  if (bodyText.trim()) {
    try {
      payload = JSON.parse(bodyText);
    } catch (_error) {
      payload = null;
    }
  }

  const errorPayload = payload && typeof payload === "object" ? payload.error : null;
  const hasErrorPayload = Boolean(errorPayload);

  return {
    ok: response.ok && !hasErrorPayload,
    status: response.status,
    bodyText,
    payload,
    hasErrorPayload,
    errorMessage: hasErrorPayload ? formatUpstreamError(errorPayload) : "",
    streamStarted: false,
  };
}

function isUnsupportedImageStreamingResponse(outcome) {
  const responseBody = `${outcome?.bodyText || ""} ${outcome?.errorMessage || ""}`;
  return !outcome?.streamStarted && /(stream(?:ing)?|partial_images)/i.test(responseBody) &&
    /(unsupported|not supported|not allowed|not permitted|unknown|unrecognized|unexpected)/i.test(responseBody) &&
    ([400, 404, 405, 415, 422, 501].includes(Number(outcome?.status)) || outcome?.hasErrorPayload);
}

function formatModelProtocolHttpError({ status, body, endpointPath = API_ENDPOINT_CHAT_COMPLETIONS } = {}) {
  const message = formatHttpErrorMessage({
    label: "Gemini模型请求失败",
    status,
    body,
  });
  if (Number(status) !== 404) {
    return message;
  }

  return `${message}。请确认基础 URL 指向 OpenAI 兼容服务，并开放 /${endpointPath}。`;
}

export async function requestDirectImageGeneration({
  baseUrl,
  endpointPath = API_ENDPOINT_IMAGE_GENERATIONS,
  apiKey,
  prompt,
  referenceImages,
  referenceImageLabels,
  requireAllReferenceImages = false,
  mask,
  clientRequestId,
  size,
  quality,
  format = "png",
  background = "opaque",
  imageModel = "gpt-image-2",
  selectedImageModel = imageModel,
  requestImageModel = imageModel,
  imageOptions,
  responsesModel,
  includeImageToolModel = true,
  directImageStream = false,
  reasoningEffort = DEFAULT_REASONING_EFFORT,
  fetchImpl = upstreamStreamFetch,
  onEvent,
  signal,
  timeoutMs,
}) {
  const abortScope = createRequestAbortScope({ signal, timeoutMs });
  const requestSignal = abortScope.signal;
  const effectiveSize = isGptImage26(imageModel) ? normalizeGptImage26Size(normalizeImageOptions(imageOptions).size || size) : normalizePixelImageSize(size);
  try {
    throwIfAborted(requestSignal);
  await emitEvent(onEvent, {
    type: "status",
    stage: "connecting",
    message: "正在连接生图服务",
  });

  const normalizedEndpointPath = getEffectiveDirectEndpointPath(endpointPath, referenceImages);
  buildImageOptionParameters(imageOptions, { imageModel, format, endpointPath: normalizedEndpointPath, operation: normalizedEndpointPath === API_ENDPOINT_IMAGE_EDITS ? "edit" : "generate", referenceCount: referenceImages?.length || 0 });
  let useImageStream = !(normalizeImageOptions(imageOptions).n > 1) && !["gif", "svg"].includes(format) && directImageStream !== false && (normalizedEndpointPath === API_ENDPOINT_IMAGE_GENERATIONS || normalizedEndpointPath === API_ENDPOINT_IMAGE_EDITS);
  const endpoint = `${normalizeBaseUrl(baseUrl)}/${normalizedEndpointPath}`;
  // Labels are indexed against the caller's full reference list, so pair each surviving
  // image with its own label before filtering. Otherwise label i can end up describing a
  // different part than the one uploaded at position i.
  const usableReferences = pairUsableReferenceImagesWithLabels(referenceImages, referenceImageLabels);
  if (requireAllReferenceImages && (!usableReferences.length || usableReferences.length !== referenceImages.length)) {
    throw new Error("参考编辑缺少可用图片，请重新上传本页素材");
  }
  const buildImageEditBody = ({ imageFieldName, references = usableReferences, extraPromptNote = "", stream = useImageStream } = {}) =>
    createImageEditFormData({
      prompt: buildImageEditPromptWithReferenceLabels(
        prompt,
        references.map((reference) => reference.label),
        extraPromptNote,
      ),
      sourceImages: references.map((reference) => reference.image),
      mask,
       size: effectiveSize,
      quality,
      format,
      background,
      imageModel,
      requestImageModel,
      imageOptions,
      imageFieldName,
      stream,
    });
  let requestBody;
  let isMultipartRequest = false;
  if (normalizedEndpointPath === API_ENDPOINT_IMAGE_EDITS) {
    isMultipartRequest = true;
    requestBody = await buildImageEditBody();
  } else if (normalizedEndpointPath === API_ENDPOINT_RESPONSES) {
    requestBody = createResponsesRequestBody({
      prompt,
      referenceImages,
      referenceImageLabels,
       size: effectiveSize,
      quality,
      format,
      background,
      responsesModel: responsesModel || imageModel,
      imageModel,
      requestImageModel,
      imageOptions,
      includeImageToolModel,
      reasoningEffort,
      stream: false,
    });
  } else if (normalizedEndpointPath === API_ENDPOINT_CHAT_COMPLETIONS) {
    requestBody = createChatCompletionsImageRequestBody({
      prompt,
      referenceImages,
      referenceImageLabels,
       size: effectiveSize,
      quality,
      format,
      background,
      imageModel,
      requestImageModel,
      imageOptions,
    });
  } else {
    requestBody = createDirectImageRequestBody({
      prompt,
       size: effectiveSize,
      quality,
      format,
      background,
      imageModel,
      requestImageModel,
      imageOptions,
      stream: useImageStream,
    });
  }
  const requestHeaders = {
    Authorization: `Bearer ${apiKey}`,
  };
  let postAttempt = 0;
  if (!isMultipartRequest) {
    requestHeaders["Content-Type"] = "application/json";
  }
  // Node reports every transport failure on this hop as a bare `TypeError: fetch
  // failed` and hides the real reason (ENOTFOUND, ECONNREFUSED, a TLS error,
  // UND_ERR_CONNECT_TIMEOUT) one or more levels down in `cause`. The streaming
  // route already unwraps that chain; without the same treatment here a direct-route
  // failure cannot be told apart from an unreachable relay, a wrong endpoint, or a
  // refused connection. Name the endpoint too, because this route rewrites the
  // configured path (`images/generations` becomes `images/edits` once references are
  // attached), so the URL that actually failed is not the one that was configured.
  const postRequest = async (body, streamRequested = useImageStream) => {
    try {
      return await fetchWithAbort((url, init) => requestWithReasoningFallback(fetchImpl, url, init, {
        onAdjustment: (event) => emitEvent(onEvent, { type: "status", ...event }),
      }), endpoint, {
        method: "POST",
        headers: {
          ...requestHeaders,
          Accept: streamRequested ? "text/event-stream" : "application/json",
          ...(clientRequestId ? { "X-Client-Request-Id": `${clientRequestId}-${++postAttempt}` } : {}),
        },
        body: isMultipartRequest ? body : JSON.stringify(body),
      }, requestSignal);
    } catch (error) {
      if (requestSignal?.aborted) {
        throw createAbortError(requestSignal.reason, error instanceof Error ? error.message : undefined);
      }

      const detail = formatFetchFailureDetail(error);
      throw new Error(
        `直连图片请求连接失败（${endpoint}）${detail ? `：${detail}` : "。"}`,
        { cause: error },
      );
    }
  };

  // Relays disagree on how to receive several reference images. Walk a bounded ladder from
  // the official shape down to a single part, and only when the rejection actually names a
  // missing image field so an unrelated failure still costs one request.
  const multipartAttempts =
    isMultipartRequest && usableReferences.length > 1
      ? [
          { imageFieldName: MULTI_IMAGE_FIELD_NAME },
          {
            imageFieldName: SINGLE_IMAGE_FIELD_NAME,
            statusMessage: `上游未识别 ${MULTI_IMAGE_FIELD_NAME} 多图字段，正在改用重复 ${SINGLE_IMAGE_FIELD_NAME} 字段重试。`,
            imageFieldFallbackUsed: true,
          },
          {
            imageFieldName: SINGLE_IMAGE_FIELD_NAME,
            references: usableReferences.slice(0, 1),
            statusMessage: `上游只接受单张参考图，正在改用第 1 张参考图重试，已放弃其余 ${usableReferences.length - 1} 张。`,
            extraPromptNote: `Provider limitation: only reference image 1 of ${usableReferences.length} could be uploaded. ${usableReferences.length - 1} additional reference image(s) were not sent. Rely only on the attached reference and the text above; do not invent the missing references.`,
            imageFieldFallbackUsed: true,
            referenceImageReductionUsed: true,
          },
        ]
      : [{ imageFieldName: undefined }];

  let outcome = null;
  let imageFieldFallbackUsed = false;
  let referenceImageReductionUsed = false;
  let streamFallbackUsed = false;
  let uploadedReferenceImageCount = usableReferences.length;

  for (const [attemptIndex, attempt] of multipartAttempts.entries()) {
    if (requireAllReferenceImages && attempt.referenceImageReductionUsed) {
      throw new Error("当前图像接口未接受多张参考图，无法完成本页编辑");
    }
    if (attempt.statusMessage) {
      await emitEvent(onEvent, {
        type: "status",
        stage: "connecting",
        message: attempt.statusMessage,
      });
    }

    const attemptBody =
      attemptIndex === 0
        ? requestBody
        : await buildImageEditBody({
            imageFieldName: attempt.imageFieldName,
            references: attempt.references,
            extraPromptNote: attempt.extraPromptNote,
          });
    let attemptResponse = await postRequest(attemptBody);
    outcome = await readDirectImageAttemptOutcome(attemptResponse, requestSignal, { streamRequested: useImageStream, onEvent, outputFormat: format });
    if (useImageStream && isUnsupportedImageStreamingResponse(outcome)) {
      await emitEvent(onEvent, {
        type: "status",
        stage: "connecting",
        message: "上游不支持 Images API 流式输出，正在改用普通请求重试。",
      });
      const fallbackBody = isMultipartRequest
        ? await buildImageEditBody({
            imageFieldName: attempt.imageFieldName,
            references: attempt.references || usableReferences,
            extraPromptNote: attempt.extraPromptNote,
            stream: false,
          })
        : Object.fromEntries(Object.entries(attemptBody).filter(([key]) => key !== "stream"));
      useImageStream = false;
      attemptResponse = await postRequest(fallbackBody, false);
      outcome = await readDirectImageAttemptOutcome(attemptResponse, requestSignal, { onEvent });
      streamFallbackUsed = true;
    }

    if (attemptIndex > 0) {
      imageFieldFallbackUsed = Boolean(attempt.imageFieldFallbackUsed);
      referenceImageReductionUsed = Boolean(attempt.referenceImageReductionUsed);
      uploadedReferenceImageCount = (attempt.references || usableReferences).length;
    }

    if (outcome.ok) {
      break;
    }

    const hasNextAttempt = attemptIndex < multipartAttempts.length - 1;
    const canWalkLadder =
      hasNextAttempt &&
      !outcome.streamStarted &&
      isMissingMultipartImageFieldError({
        status: outcome.status,
        body: outcome.bodyText,
        hasErrorPayload: outcome.hasErrorPayload,
      });

    if (!canWalkLadder) {
      throw new Error(
        outcome.hasErrorPayload && attemptResponse.ok
          ? outcome.errorMessage || "Direct image generation failed."
          : formatHttpErrorMessage({
              label: "Direct image generation failed",
              status: outcome.status,
              body: outcome.bodyText,
            }),
      );
    }
  }

  const results = Array.isArray(outcome.payload?.data) ? outcome.payload.data : [outcome.payload];
  const images = [];
  for (const result of results) {
    const base64 = await extractDirectFinalImageFromPayload(result, fetchImpl, requestSignal);
    if (!base64) throw new Error("上游多图结果缺少图像内容。");
    images.push({ base64, format: outcome.payload?.output_format || format });
  }
  const finalImageBase64 = images[0]?.base64;
  if (!finalImageBase64) {
    throw new Error("Direct image response ended without a final image.");
  }

  await emitEvent(onEvent, { type: "final_image", base64: finalImageBase64 });

  return {
    finalImageBase64,
    images,
    ...extractImageResultMetadata(outcome.payload),
    responseCompleted: true,
    fallbackUsed: false,
    streamFallbackUsed,
    sizeFallbackUsed: false,
    requestedSize: effectiveSize,
    effectiveSize,
    format,
    imageModel,
    selectedImageModel,
    requestImageModel,
    responsesModel,
    imageRoute: "b",
    endpointPath: normalizedEndpointPath,
    imageFieldFallbackUsed,
    referenceImageReductionUsed,
    uploadedReferenceImageCount,
  };
  } finally {
    abortScope.dispose();
  }
}

export async function requestGrokImageGeneration({
  baseUrl,
  endpointPath = API_ENDPOINT_IMAGE_GENERATIONS,
  apiKey,
  prompt,
  sourceImage,
  referenceImages,
  referenceImageLabels,
  mask,
  size,
  quality,
  format = "png",
  aspectRatio,
  imageModel = "grok-imagine-image-2.0",
  fetchImpl = upstreamStreamFetch,
  onEvent,
  signal,
  timeoutMs,
}) {
  if (mask) {
    throw new Error("Grok 生图不支持本地蒙版编辑，请切换到 GPT 路由模式。 ".trim());
  }

  const abortScope = createRequestAbortScope({ signal, timeoutMs });
  const requestSignal = abortScope.signal;
  const effectiveSize = normalizePixelImageSize(size, aspectRatio);
  try {
    throwIfAborted(requestSignal);
    await emitEvent(onEvent, {
      type: "status",
      stage: "connecting",
      message: "正在连接 Grok 生图服务",
    });

    const effectiveReferences = getGrokReferenceImages(referenceImages, sourceImage);
    const normalizedEndpointPath = getEffectiveGrokEndpointPath(endpointPath, effectiveReferences);
    const endpoint = `${normalizeBaseUrl(baseUrl)}/${normalizedEndpointPath}`;
    const requestBody = createGrokImageGenerationRequestBody({
      prompt,
      referenceImages: effectiveReferences,
      referenceImageLabels,
      size: effectiveSize,
      quality,
      aspectRatio,
      imageModel,
    });
    const response = await fetchWithAbort(fetchImpl, endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(requestBody),
    }, requestSignal);

    if (!response.ok) {
      throw new Error(
        formatHttpErrorMessage({
          label: "Grok 图片生成失败",
          status: response.status,
          body: await readResponseText(response, requestSignal),
        }),
      );
    }

    await emitEvent(onEvent, {
      type: "status",
      stage: "waiting_final",
      message: "正在等待 Grok 最终图片",
    });

    const finalImageBase64 = await readDirectFinalImageFromJsonResponse(response, fetchImpl, requestSignal);
    if (!finalImageBase64) {
      throw new Error("Grok 响应结束，但没有拿到最终图片。");
    }

    await emitEvent(onEvent, {
      type: "final_image",
      base64: finalImageBase64,
    });

    return {
      finalImageBase64,
      responseCompleted: true,
      fallbackUsed: false,
      streamFallbackUsed: false,
      sizeFallbackUsed: false,
      requestedSize: effectiveSize,
      effectiveSize,
      format,
      imageModel,
      imageRoute: "d",
      endpointPath: normalizedEndpointPath,
      referenceImageCount: effectiveReferences.length,
    };
  } finally {
    abortScope.dispose();
  }
}

export async function requestModelProtocolImageGeneration({
  baseUrl,
  apiKey,
  prompt,
  referenceImages,
  referenceImageLabels,
  size,
  quality,
  format = "png",
  aspectRatio,
  imageModel = "gemini-3.1-flash-image-preview",
  fetchImpl = upstreamStreamFetch,
  onEvent,
  signal,
  timeoutMs,
}) {
  const abortScope = createRequestAbortScope({ signal, timeoutMs });
  const requestSignal = abortScope.signal;
  const effectiveSize = normalizeModelProtocolImageSize(size);
  try {
    throwIfAborted(requestSignal);
  await emitEvent(onEvent, {
    type: "status",
    stage: "connecting",
    message: "Connecting model protocol image model.",
  });

  const normalizedBaseUrl = normalizeBaseUrl(baseUrl);
  const normalizedModel = String(imageModel || "gemini-3.1-flash-image-preview").trim();
  const usesGeminiImageGeneration = isGeminiImageGenerationModel(normalizedModel);
  const endpointPath = usesGeminiImageGeneration ? API_ENDPOINT_IMAGE_GENERATIONS : API_ENDPOINT_CHAT_COMPLETIONS;
  const endpoint = `${normalizedBaseUrl}/${endpointPath}`;
  const requestBody = usesGeminiImageGeneration
    ? createGeminiImageGenerationRequestBody({
        prompt,
        referenceImages,
        referenceImageLabels,
         size: effectiveSize,
        aspectRatio,
        imageModel: normalizedModel,
      })
    : {
        model: normalizedModel,
        messages: buildChatCompletionsImageMessages({ prompt, referenceImages, referenceImageLabels }),
      };
  const response = await fetchWithAbort(fetchImpl, endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(requestBody),
  }, requestSignal);

  if (!response.ok) {
    throw new Error(formatModelProtocolHttpError({ status: response.status, body: await readResponseText(response, requestSignal), endpointPath }));
  }

  await emitEvent(onEvent, {
    type: "status",
    stage: "waiting_final",
    message: "Waiting for model protocol image result.",
  });

  const finalImageBase64 = await readDirectFinalImageFromJsonResponse(response, fetchImpl, requestSignal);
  if (!finalImageBase64) {
    throw new Error("Model protocol image response ended without a final image.");
  }

  await emitEvent(onEvent, {
    type: "final_image",
    base64: finalImageBase64,
  });

  return {
    finalImageBase64,
    responseCompleted: true,
    fallbackUsed: false,
    streamFallbackUsed: false,
    sizeFallbackUsed: false,
    requestedSize: effectiveSize,
    effectiveSize,
    format,
    imageModel: normalizedModel,
    imageRoute: "c",
    protocol: usesGeminiImageGeneration ? "model-image-generations" : "model-chat-completions",
  };
  } finally {
    abortScope.dispose();
  }
}

export async function requestImageEdit({
  baseUrl,
  apiKey,
  prompt,
  sourceImage,
  mask,
  markup,
  size,
  quality,
  format = "png",
  imageModel = "gpt-image-2",
  selectedImageModel = imageModel,
  requestImageModel = imageModel,
  imageOptions,
  directImageStream = false,
  fetchImpl = upstreamStreamFetch,
  onEvent,
  signal,
  timeoutMs,
}) {
  const abortScope = createRequestAbortScope({ signal, timeoutMs });
  const requestSignal = abortScope.signal;
  const effectiveSize = isGptImage26(imageModel) ? normalizeGptImage26Size(normalizeImageOptions(imageOptions).size || size) : normalizePixelImageSize(size);
  try {
    throwIfAborted(requestSignal);
  await emitEvent(onEvent, {
    type: "status",
    stage: "connecting",
    message: "Connecting image edit model.",
  });

  const endpoint = `${normalizeBaseUrl(baseUrl)}/images/edits`;
  let useImageStream = Boolean(directImageStream);
  const buildBody = (stream) => createImageEditFormData({
    prompt,
    sourceImage,
    mask,
    markup,
    imageOptions,
    size: effectiveSize,
    quality,
    format,
    imageModel,
    requestImageModel,
    stream,
  });
  const postEdit = async (stream) => fetchWithAbort(fetchImpl, endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: stream ? "text/event-stream" : "application/json",
    },
    body: await buildBody(stream),
  }, requestSignal);
  let response = await postEdit(useImageStream);
  let outcome = await readDirectImageAttemptOutcome(response, requestSignal, { streamRequested: useImageStream, onEvent, outputFormat: format });
  let streamFallbackUsed = false;
  if (useImageStream && isUnsupportedImageStreamingResponse(outcome)) {
    await emitEvent(onEvent, {
      type: "status",
      stage: "connecting",
      message: "上游不支持 Images API 流式输出，正在改用普通请求重试。",
    });
    useImageStream = false;
    response = await postEdit(false);
    outcome = await readDirectImageAttemptOutcome(response, requestSignal, { onEvent });
    streamFallbackUsed = true;
  }

  if (!outcome.ok) {
    throw new Error(
      outcome.hasErrorPayload && response.ok
        ? outcome.errorMessage || "Image edit request failed."
        : formatHttpErrorMessage({
        label: "Image edit request failed",
        status: outcome.status,
        body: outcome.bodyText,
      }),
    );
  }

  const finalImageBase64 = await extractDirectFinalImageFromPayload(outcome.payload, fetchImpl, requestSignal);
  if (!finalImageBase64) {
    throw new Error("Image edit response ended without a final image.");
  }

  await emitEvent(onEvent, {
    type: "final_image",
    base64: finalImageBase64,
  });

  return {
    finalImageBase64,
    responseCompleted: true,
    fallbackUsed: false,
    streamFallbackUsed,
    sizeFallbackUsed: false,
    requestedSize: effectiveSize,
    effectiveSize,
    format,
    imageModel,
    selectedImageModel,
    requestImageModel,
    imageRoute: "edit",
    ...extractImageResultMetadata(outcome.payload),
  };
  } finally {
    abortScope.dispose();
  }
}

export async function requestImageGeneration({
  baseUrl,
  apiKey,
  prompt,
  referenceImages,
  referenceImageLabels,
  size,
  quality,
  format = "png",
  background = "opaque",
  responsesModel,
  imageModel = "gpt-image-2",
  imageOptions,
  includeImageToolModel = true,
  endpointPath = API_ENDPOINT_RESPONSES,
  reasoningEffort = DEFAULT_REASONING_EFFORT,
  fetchImpl = upstreamStreamFetch,
  statusHeartbeatMs = 0,
  responseRecoveryMaxPolls = DEFAULT_RESPONSE_RECOVERY_MAX_POLLS,
  responseRecoveryPollDelayMs = DEFAULT_RESPONSE_RECOVERY_POLL_DELAY_MS,
  originalResponseRecoverySignal,
  originalResponseRecoveryTimeoutMs,
  recoverOriginalOnAbort,
  allowUnknownResultRetry = true,
  onResponseId,
  onEvent,
  signal,
  timeoutMs,
}) {
  const abortScope = createRequestAbortScope({ signal, timeoutMs });
  const requestSignal = abortScope.signal;
  const normalizedSize = isGptImage26(imageModel) ? normalizeGptImage26Size(normalizeImageOptions(imageOptions).size || size) : normalizePixelImageSize(size);
  try {
    if (format === "svg") {
      return await requestDirectImageGeneration({ baseUrl, endpointPath: "responses", apiKey, prompt, referenceImages, referenceImageLabels, size: normalizedSize, quality, format, background, imageModel, responsesModel, imageOptions, includeImageToolModel, reasoningEffort, fetchImpl, onEvent, signal: requestSignal, directImageStream: false });
    }
    throwIfAborted(requestSignal);
  await emitEvent(onEvent, {
    type: "status",
    stage: "connecting",
    message: "正在连接上游服务",
  });

  const normalizedEndpointPath = normalizeApiEndpointPath(endpointPath, API_ENDPOINT_RESPONSES);
  const endpoint = `${normalizeBaseUrl(baseUrl)}/${normalizedEndpointPath}`;
  if (normalizedEndpointPath === API_ENDPOINT_CHAT_COMPLETIONS) {
    const response = await fetchWithAbort(fetchImpl, endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(
        createChatCompletionsImageRequestBody({
          prompt,
          referenceImages,
          referenceImageLabels,
           size: normalizedSize,
          quality,
          format,
          background,
          imageModel: responsesModel,
        }),
      ),
    }, requestSignal);

    if (!response.ok) {
      throw new Error(
        formatHttpErrorMessage({
          label: "Responses image generation failed",
          status: response.status,
          body: await readResponseText(response, requestSignal),
        }),
      );
    }

    await emitEvent(onEvent, {
      type: "status",
      stage: "waiting_final",
      message: "正在等待最终图片",
    });

    const finalImageBase64 = await readDirectFinalImageFromJsonResponse(response, fetchImpl, requestSignal);
    if (!finalImageBase64) {
      throw new Error("上游响应结束，但没有拿到最终图片。");
    }

    await emitEvent(onEvent, {
      type: "final_image",
      base64: finalImageBase64,
    });

    return {
      finalImageBase64,
      responseCompleted: true,
      fallbackUsed: false,
      streamFallbackUsed: false,
      sizeFallbackUsed: false,
       requestedSize: normalizedSize,
       effectiveSize: normalizedSize,
      format,
      responsesModel,
      imageRoute: "a",
      endpointPath: normalizedEndpointPath,
    };
  }

  const effectiveSize = normalizedSize;
  const requestBody = JSON.stringify(
    createResponsesRequestBody({
      prompt,
      referenceImages,
      referenceImageLabels,
      size: effectiveSize,
      quality,
      format,
      background,
      responsesModel,
      imageModel,
      imageOptions,
      includeImageToolModel,
      reasoningEffort,
      stream: true,
    }),
  );
  const buildRequestInit = () => ({
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: requestBody,
    ...(requestSignal ? { signal: requestSignal } : {}),
  });

  const fetchWithHeartbeat = (isAutomaticRetry) => {
    throwIfAborted(requestSignal);
    return waitWithStatusHeartbeat(requestWithReasoningFallback(fetchImpl, endpoint, buildRequestInit(), {
      onAdjustment: (event) => emitEvent(onEvent, { type: "status", ...event }),
    }), {
      onEvent,
      intervalMs: statusHeartbeatMs,
      message: isAutomaticRetry
        ? "重试中"
        : formatStatusHeartbeatMessage("waiting_upstream", statusHeartbeatMs),
      stage: isAutomaticRetry ? "retrying_upstream" : "waiting_upstream",
      signal: requestSignal,
    });
  };

  const maxUnknownResultRetries = 1;
  let unknownResultRetryCount = 0;
  let lastPartialImageBase64 = "";
  const markUnknownResultBlocked = (error, reason) => {
    if (!allowUnknownResultRetry && error && typeof error === "object") {
      error.originalResponseRecovery = "unavailable";
      error.originalResponseRecoveryReason = reason;
      error.originalResponseAutoRetryBlocked = true;
    }
    return error;
  };

  while (true) {
    throwIfAborted(requestSignal);
    const isAutomaticRetry = unknownResultRetryCount > 0;
    let response;
    try {
      response = await fetchWithHeartbeat(isAutomaticRetry);
    } catch (error) {
      const detail = formatFetchFailureDetail(error);
      if (requestSignal?.aborted) {
        throw createAbortError(requestSignal.reason, detail);
      }

      throw markUnknownResultBlocked(
        new Error(
          isAutomaticRetry
            ? `自动重试请求连接失败，不再继续重试。${detail ? ` ${detail}` : ""}`
            : `流式连接失败，原任务状态未知；系统未自动重新生成。${detail ? ` ${detail}` : ""}`,
          { cause: error },
        ),
        "stream_connection_failed",
      );
    }

    let result;
    if (!response.ok) {
      let responseBody;
      try {
        responseBody = await readResponseText(response, requestSignal);
      } catch (error) {
        if (requestSignal?.aborted) {
          throw createAbortError(requestSignal.reason, error instanceof Error ? error.message : undefined);
        }

        const detail = formatFetchFailureDetail(error);
        throw markUnknownResultBlocked(
          new Error(
            isAutomaticRetry
              ? `自动重试请求的错误响应读取失败，不再继续重试。${detail ? ` ${detail}` : ""}`
              : `生成请求的错误响应读取失败，原任务状态未知，系统未自动重新生成。${detail ? ` ${detail}` : ""}`,
            { cause: error },
          ),
          "error_response_body_failed",
        );
      }
      const recoverableFailure = getRecoverableHttpResponseFailure({
        status: response.status,
        body: responseBody,
      });

      if (!recoverableFailure) {
        throw new Error(
          formatHttpErrorMessage({
            label: isAutomaticRetry ? "自动重试请求失败" : "生成请求失败",
            status: response.status,
            body: responseBody,
          }),
        );
      }

      // A relay can return HTTP 402 after it has already created the upstream
      // Responses task. Treat this as a GET-only recovery attempt; re-POSTing
      // here would create a second billable task while the first one is alive.
      await onResponseId?.(recoverableFailure.responseId);
      result = {
        finalImageBase64: "",
        partialImages: [],
        responseCompleted: false,
        events: [],
        responseId: recoverableFailure.responseId,
        originalResponseRecoveryOnly: true,
      };
    } else {
      if (!response.body) {
        throw markUnknownResultBlocked(
          new Error(
            isAutomaticRetry
              ? "自动重试接口没有返回可读取的流，不再继续重试。"
              : "接口没有返回可读取的流；原任务状态未知，系统未自动重新生成。",
          ),
          "missing_response_body",
        );
      }

      await emitEvent(onEvent, {
        type: "status",
        stage: isAutomaticRetry ? "retrying_upstream" : "generating",
        message: isAutomaticRetry ? "重试中" : "正在生成图片",
      });

      try {
        result = await consumeResponsesSse(response.body, {
          onEvent,
          onResponseId,
          statusHeartbeatMs,
          statusHeartbeatStage: isAutomaticRetry ? "retrying_upstream" : "waiting_final",
          statusHeartbeatMessage: isAutomaticRetry ? "重试中" : undefined,
          signal: requestSignal,
        });
      } catch (error) {
        const shouldRecoverOriginal =
          error?.name === "AbortError" &&
          typeof recoverOriginalOnAbort === "function" &&
          recoverOriginalOnAbort(error) === true;
        if (!shouldRecoverOriginal) {
          throw error;
        }

        // The stream lifetime ended locally, but the provider already accepted a
        // Responses task. Do not reuse the cancelled stream signal or issue a
        // second POST: only the original task's GET recovery path is allowed.
        const bufferedResult = error?.bufferedResponsesSseResult;
        result = {
          finalImageBase64: String(bufferedResult?.finalImageBase64 || "").trim(),
          partialImages: Array.isArray(bufferedResult?.partialImages) ? bufferedResult.partialImages : [],
          responseCompleted: Boolean(bufferedResult?.responseCompleted),
          events: Array.isArray(bufferedResult?.events) ? bufferedResult.events : [],
          responseId: String(bufferedResult?.responseId || error.responseId || "").trim(),
          originalResponseRecoveryOnly: true,
          streamDeadlineExceeded: true,
        };
      }
    }

    const {
      responseId,
      originalResponseRecoveryOnly = false,
      streamDeadlineExceeded = false,
      ...safeResult
    } = result;
    // Partials are the only image this request ever produced when the upstream
    // result cannot be confirmed. Carry the newest one across the retry, because a
    // retry that produces nothing must not discard the first attempt's preview.
    const attemptPartialImages = Array.isArray(result.partialImages) ? result.partialImages : [];
    if (attemptPartialImages.length > 0) {
      lastPartialImageBase64 = attemptPartialImages[attemptPartialImages.length - 1] || lastPartialImageBase64;
    }

    if (result.finalImageBase64) {
      return {
        ...safeResult,
        fallbackUsed: false,
        streamFallbackUsed: false,
        sizeFallbackUsed: false,
        requestedSize: normalizedSize,
        effectiveSize,
        format,
        endpointPath: normalizedEndpointPath,
      };
    }

    const recoverySignal = streamDeadlineExceeded ? originalResponseRecoverySignal : requestSignal;
    const recoveryResult = responseId && (!streamDeadlineExceeded || recoverySignal)
      ? await recoverOriginalResponse({
          endpoint,
          apiKey,
          responseId,
          fetchImpl,
          onEvent,
          maxPolls: responseRecoveryMaxPolls,
          pollDelayMs: responseRecoveryPollDelayMs,
          statusHeartbeatMs,
          signal: recoverySignal,
          ...(streamDeadlineExceeded && originalResponseRecoveryTimeoutMs
            ? { timeoutMs: originalResponseRecoveryTimeoutMs }
            : {}),
        })
      : {
          kind: "unavailable",
          reason: responseId ? "missing_recovery_signal" : "missing_response_id",
        };

    if (!streamDeadlineExceeded) {
      throwIfAborted(requestSignal);
    }

    if (recoveryResult.kind === "completed" && recoveryResult.finalImageBase64) {
      await emitEvent(onEvent, {
        type: "status",
        stage: "recovered_original",
        message: "已找回原任务的最终图片",
      });
      await emitEvent(onEvent, {
        type: "final_image",
        base64: recoveryResult.finalImageBase64,
      });
      return {
        ...safeResult,
        finalImageBase64: recoveryResult.finalImageBase64,
        responseCompleted: true,
        fallbackUsed: false,
        streamFallbackUsed: false,
        sizeFallbackUsed: false,
        recoveredOriginal: true,
        requestedSize: normalizedSize,
        effectiveSize,
        format,
        endpointPath: normalizedEndpointPath,
      };
    }

    if (
      allowUnknownResultRetry &&
      !originalResponseRecoveryOnly &&
      canRetryUnknownResult(recoveryResult) &&
      unknownResultRetryCount < maxUnknownResultRetries
    ) {
      unknownResultRetryCount += 1;
      await emitEvent(onEvent, {
        type: "status",
        stage: "retrying_upstream",
        message: "重试中",
      });
      continue;
    }

    // The recovery ladder is exhausted and the upstream never confirmed a final
    // image, but a partial already reached the user's screen. Deliver that partial
    // as the result rather than dropping an image they already saw. An explicitly
    // failed task is excluded: upstream declared its own output invalid there.
    // The image is not fully rendered, so the flag travels with it so callers can
    // mark the saved asset and the card.
    if (recoveryResult.kind !== "failed" && lastPartialImageBase64) {
      await emitEvent(onEvent, {
        type: "status",
        stage: "partial_image_fallback",
        message: "无法确认原任务的最终结果，已保留最后一张中途预览作为结果",
      });
      await emitEvent(onEvent, {
        type: "final_image",
        base64: lastPartialImageBase64,
        partialImageFallback: true,
      });
      return {
        ...safeResult,
        finalImageBase64: lastPartialImageBase64,
        responseCompleted: false,
        fallbackUsed: false,
        streamFallbackUsed: false,
        sizeFallbackUsed: false,
        partialImageFallbackUsed: true,
        requestedSize: normalizedSize,
        effectiveSize,
        format,
        endpointPath: normalizedEndpointPath,
      };
    }

    const recoveryStage = recoveryResult.kind === "failed" ? "original_failed" : "recovery_unavailable";
    const recoveryMessage = isAutomaticRetry
      ? recoveryResult.kind === "failed"
        ? "自动重试任务已失败，不再继续重试"
        : "自动重试后仍无法确认最终结果，不再继续重试"
      : recoveryResult.kind === "failed"
        ? "上游已确认原任务失败，系统未自动重新生成；请手动重试"
        : "无法确认原任务的最终结果，系统未自动重新生成；请手动重试";
    await emitEvent(onEvent, {
      type: "status",
      stage: recoveryStage,
      message: recoveryMessage,
    });

    const detail = recoveryResult.message ? ` ${recoveryResult.message}` : "";
    const error = new Error(
      isAutomaticRetry
        ? recoveryResult.kind === "failed"
          ? `自动重试的 Responses 任务已失败，不再继续重试。${detail}`
          : `原 Responses 任务结果未知，自动重试后仍未确认，请手动重试。${detail}`
        : recoveryResult.kind === "failed"
          ? `原 Responses 任务已失败，系统未自动重新生成，请手动重试。${detail}`
          : `原 Responses 任务结果未知，系统未自动重新生成，请手动重试。${detail}`,
    );
    error.originalResponseRecovery = recoveryResult.kind;
    error.originalResponseRecoveryReason = recoveryResult.reason || "";
    error.originalResponseStatus = recoveryResult.status || "";
    error.unknownResultRetryCount = unknownResultRetryCount;
    if (streamDeadlineExceeded) {
      error.creationStreamDeadlineExceeded = true;
    }
    // Creation disables unknown-result POST retries. Preserve that protection even
    // when the relay never delivered a response ID: the original task may still
    // exist upstream, so a background repair must not create a second task.
    if (streamDeadlineExceeded || !allowUnknownResultRetry) {
      error.originalResponseAutoRetryBlocked = true;
    }
    throw error;
  }
  } finally {
    abortScope.dispose();
  }
}

export function encodeChunk(value) {
  return textEncoder.encode(value);
}
