import {
  GENERATION_CONCURRENCY_FIELD,
  normalizeGenerationConcurrency,
} from "./generation-concurrency.mjs";
import {
  GENERATION_START_DELAY_FIELD,
  normalizeGenerationStartDelayMs,
} from "./generation-start-delay.mjs";
import {
  DEFAULT_DIRECT_IMAGE_MODEL,
  DEFAULT_DIRECT_RESPONSES_MODEL,
  DEFAULT_GROK_BASE_URL,
  DEFAULT_GROK_IMAGE_MODEL,
  DEFAULT_PROTOCOL_IMAGE_MODEL,
  API_ENDPOINT_RESPONSES,
  normalizeGrokEndpointPath,
  normalizeDirectImageStream,
  normalizeImageRouteConfig,
} from "./image-route-config.mjs";
import { DEFAULT_IMAGE_TOOL_MODEL, DEFAULT_RESPONSES_MODEL } from "./model-defaults.mjs";
import { normalizeDirectImageModelMappings, resolveDirectImageModelMapping } from "./direct-image-model-mapping.mjs";
import { normalizeImageQualityForRoute } from "./image-quality-options.mjs";
import { getDefaultGenerationSize, getDefaultModelProtocolImageSize } from "./generation-size-options.mjs";

export const BROWSER_CONFIG_STORAGE_KEY = "image-studio-browser-config-v1";
export const CLIENT_SESSION_STORAGE_KEY = "image-studio-client-session-id";
export const DEFAULT_BROWSER_BASE_URL = "https://api.openai.com/v1";
export const DEFAULT_BROWSER_RESPONSES_MODEL = DEFAULT_RESPONSES_MODEL;

function getLocalStorage() {
  try {
    return globalThis.window?.localStorage || null;
  } catch {
    return null;
  }
}

export function getOrCreateClientSessionId(storage = getLocalStorage()) {
  const next = `studio-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  try {
    const existing = storage?.getItem?.(CLIENT_SESSION_STORAGE_KEY);
    if (existing) return existing;
    storage?.setItem?.(CLIENT_SESSION_STORAGE_KEY, next);
  } catch {
    // Keep the session usable when the browser cannot persist its ID.
  }
  return next;
}

export function maskBrowserApiKey(apiKey) {
  if (!apiKey) {
    return "";
  }

  if (apiKey.length <= 8) {
    return `${apiKey.slice(0, 2)}***`;
  }

  return `${apiKey.slice(0, 4)}***${apiKey.slice(-4)}`;
}

export function normalizeBrowserPrivateConfig(source = {}, { preserveRootBaseUrls = false } = {}) {
  const routeConfig = normalizeImageRouteConfig(source, {
    defaultBaseUrl: DEFAULT_BROWSER_BASE_URL,
    defaultResponsesModel: DEFAULT_BROWSER_RESPONSES_MODEL,
    preserveRootBaseUrls,
  });

  return {
    imageRoute: routeConfig.imageRoute,
    ...(routeConfig.imageOptions ? { imageOptions: routeConfig.imageOptions } : {}),
    baseUrl: routeConfig.baseUrl || DEFAULT_BROWSER_BASE_URL,
    apiKey: routeConfig.apiKey,
    endpointPath: routeConfig.endpointPath,
    responsesModel: routeConfig.responsesModel || DEFAULT_BROWSER_RESPONSES_MODEL,
    imageToolModel: routeConfig.imageToolModel || DEFAULT_IMAGE_TOOL_MODEL,
    includeImageToolModel: routeConfig.includeImageToolModel,
    directImageBaseUrl: routeConfig.directImageBaseUrl || DEFAULT_BROWSER_BASE_URL,
    directImageApiKey: routeConfig.directImageApiKey,
    directImageEndpointPath: routeConfig.directImageEndpointPath,
    directImageModel: routeConfig.directImageModel || DEFAULT_DIRECT_IMAGE_MODEL,
    directImageModelMappings: routeConfig.directImageModelMappings,
    directImageStream: normalizeDirectImageStream(source.directImageStream),
    directTextBaseUrl: routeConfig.directTextBaseUrl || DEFAULT_BROWSER_BASE_URL,
    directTextApiKey: routeConfig.directTextApiKey,
    directTextEndpointPath: routeConfig.directTextEndpointPath,
    directTextModel: routeConfig.directTextModel || DEFAULT_DIRECT_RESPONSES_MODEL,
    // Legacy aliases are kept in browser storage/request payloads for old
    // local clients and are normalized to the image/text channels above.
    directBaseUrl: routeConfig.directBaseUrl || DEFAULT_BROWSER_BASE_URL,
    directApiKey: routeConfig.directApiKey,
    directEndpointPath: routeConfig.directEndpointPath,
    directResponsesModel: routeConfig.directResponsesModel || DEFAULT_DIRECT_RESPONSES_MODEL,
    protocolBaseUrl: routeConfig.protocolBaseUrl || DEFAULT_BROWSER_BASE_URL,
    protocolApiKey: routeConfig.protocolApiKey,
    protocolImageModel: routeConfig.protocolImageModel || DEFAULT_PROTOCOL_IMAGE_MODEL,
    grokBaseUrl: routeConfig.grokBaseUrl || DEFAULT_GROK_BASE_URL,
    grokApiKey: routeConfig.grokApiKey,
    grokEndpointPath: normalizeGrokEndpointPath(routeConfig.grokEndpointPath),
    grokImageModel: routeConfig.grokImageModel || DEFAULT_GROK_IMAGE_MODEL,
    [GENERATION_START_DELAY_FIELD]: normalizeGenerationStartDelayMs(source?.[GENERATION_START_DELAY_FIELD]),
    [GENERATION_CONCURRENCY_FIELD]: normalizeGenerationConcurrency(source?.[GENERATION_CONCURRENCY_FIELD]),
  };
}

export function readBrowserPrivateConfig(storage = getLocalStorage()) {
  try {
    const raw = storage?.getItem?.(BROWSER_CONFIG_STORAGE_KEY);
    if (!raw) {
      return null;
    }

    return normalizeBrowserPrivateConfig(JSON.parse(raw), { preserveRootBaseUrls: true });
  } catch (_error) {
    return null;
  }
}

export async function restoreDesktopBrowserConfig(storage = getLocalStorage(), desktopConfig = globalThis.window?.studioDesktopConfig) {
  if (!desktopConfig) return;
  const savedConfig = await desktopConfig.readConfig();
  if (savedConfig) {
    const normalized = normalizeBrowserPrivateConfig(savedConfig, { preserveRootBaseUrls: true });
    storage?.setItem?.(BROWSER_CONFIG_STORAGE_KEY, JSON.stringify(normalized));
  } else {
    const browserConfig = readBrowserPrivateConfig(storage);
    if (browserConfig) await desktopConfig.saveConfig(browserConfig);
  }
}

export function toPublicBrowserConfig(privateConfig, baseConfig = {}) {
  const normalized = normalizeBrowserPrivateConfig(privateConfig, { preserveRootBaseUrls: true });
  const publicDefaults = { ...(baseConfig.defaults || {}) };
  const imageRoute = normalized.imageRoute || "a";
  if (Object.prototype.hasOwnProperty.call(publicDefaults, "size")) {
    const size = String(publicDefaults.size || "").trim();
    if (!size || size.toLowerCase() === "auto") {
      publicDefaults.size = imageRoute === "c"
        ? getDefaultModelProtocolImageSize()
        : getDefaultGenerationSize("4:5");
    }
  }
  if (Object.prototype.hasOwnProperty.call(publicDefaults, "quality")) {
    const imageModel = imageRoute === "d"
      ? normalized.grokImageModel
      : imageRoute === "c"
        ? normalized.protocolImageModel
        : imageRoute === "b"
          ? resolveDirectImageModelMapping(normalized.directImageModel, normalized.directImageModelMappings).imageModel
          : normalized.imageToolModel;
    publicDefaults.quality = normalizeImageQualityForRoute(publicDefaults.quality, { imageRoute, imageModel });
  }
  const apiKeyConfigured = Boolean(normalized.apiKey) || Boolean(baseConfig.apiKeyConfigured);
  const directImageApiKeyConfigured =
    Boolean(normalized.directImageApiKey) || Boolean(baseConfig.directImageApiKeyConfigured);
  const directTextApiKeyConfigured =
    Boolean(normalized.directTextApiKey) || Boolean(baseConfig.directTextApiKeyConfigured);
  const directApiKeyConfigured =
    directImageApiKeyConfigured || directTextApiKeyConfigured || Boolean(baseConfig.directApiKeyConfigured);
  const protocolApiKeyConfigured = Boolean(normalized.protocolApiKey) || Boolean(baseConfig.protocolApiKeyConfigured);
  const grokApiKeyConfigured = Boolean(normalized.grokApiKey) || Boolean(baseConfig.grokApiKeyConfigured);
  return {
    ...baseConfig,
    ...(normalized.imageOptions ? { imageOptions: normalized.imageOptions } : {}),
    baseUrl: normalized.baseUrl,
    apiKeyConfigured,
    apiKeyMask: normalized.apiKey ? maskBrowserApiKey(normalized.apiKey) : baseConfig.apiKeyMask,
    endpointPath: normalized.endpointPath,
    responsesModel: normalized.responsesModel,
    imageToolModel: normalized.imageToolModel,
    includeImageToolModel: normalized.includeImageToolModel,
    imageRoute: normalized.imageRoute,
    directImageBaseUrl: normalized.directImageBaseUrl,
    directImageApiKeyConfigured,
    directImageApiKeyMask: normalized.directImageApiKey
      ? maskBrowserApiKey(normalized.directImageApiKey)
      : baseConfig.directImageApiKeyMask,
    directImageEndpointPath: normalized.directImageEndpointPath,
    directImageModel: normalized.directImageModel,
    directImageModelMappings: normalized.directImageModelMappings,
    directImageStream: normalized.directImageStream,
    directTextBaseUrl: normalized.directTextBaseUrl,
    directTextApiKeyConfigured,
    directTextApiKeyMask: normalized.directTextApiKey
      ? maskBrowserApiKey(normalized.directTextApiKey)
      : baseConfig.directTextApiKeyMask,
    directTextEndpointPath: normalized.directTextEndpointPath,
    directTextModel: normalized.directTextModel,
    directBaseUrl: normalized.directBaseUrl,
    directApiKeyConfigured,
    directApiKeyMask: normalized.directApiKey ? maskBrowserApiKey(normalized.directApiKey) : baseConfig.directApiKeyMask,
    directEndpointPath: normalized.directEndpointPath,
    directResponsesModel: normalized.directResponsesModel,
    protocolBaseUrl: normalized.protocolBaseUrl,
    protocolApiKeyConfigured,
    protocolApiKeyMask: normalized.protocolApiKey ? maskBrowserApiKey(normalized.protocolApiKey) : baseConfig.protocolApiKeyMask,
    protocolImageModel: normalized.protocolImageModel,
    grokBaseUrl: normalized.grokBaseUrl,
    grokApiKeyConfigured,
    grokApiKeyMask: normalized.grokApiKey ? maskBrowserApiKey(normalized.grokApiKey) : baseConfig.grokApiKeyMask,
    grokEndpointPath: normalized.grokEndpointPath,
    grokImageModel: normalized.grokImageModel,
    defaults: {
      ...publicDefaults,
      [GENERATION_START_DELAY_FIELD]: normalized[GENERATION_START_DELAY_FIELD],
      [GENERATION_CONCURRENCY_FIELD]: normalized[GENERATION_CONCURRENCY_FIELD],
    },
  };
}

export function saveBrowserPrivateConfig(payload, storage = getLocalStorage()) {
  const current = readBrowserPrivateConfig(storage) || normalizeBrowserPrivateConfig();
  const next = normalizeBrowserPrivateConfig(
    {
      ...current,
      ...(payload.imageOptions !== undefined ? { imageOptions: payload.imageOptions } : {}),
      baseUrl: payload.baseUrl,
      apiKey: payload.apiKey ? payload.apiKey : current.apiKey,
      endpointPath: payload.endpointPath || current.endpointPath,
      responsesModel: payload.responsesModel,
      imageToolModel: payload.imageToolModel || current.imageToolModel,
      includeImageToolModel: payload.includeImageToolModel ?? current.includeImageToolModel,
      imageRoute: payload.imageRoute || current.imageRoute,
      directImageBaseUrl: payload.directImageBaseUrl || payload.directBaseUrl || current.directImageBaseUrl,
      directImageApiKey: payload.directImageApiKey
        ? payload.directImageApiKey
        : payload.directApiKey
          ? payload.directApiKey
          : current.directImageApiKey,
      directImageEndpointPath: payload.directImageEndpointPath || payload.directEndpointPath || current.directImageEndpointPath,
      directImageModel: payload.directImageModel || current.directImageModel,
      directImageStream: payload.directImageStream === undefined
        ? current.directImageStream
        : normalizeDirectImageStream(payload.directImageStream),
      directImageModelMappings: payload.directImageModelMappings === undefined
        ? current.directImageModelMappings
        : payload.directImageModelMappings,
      directTextBaseUrl: payload.directTextBaseUrl || payload.directBaseUrl || current.directTextBaseUrl,
      directTextApiKey: payload.directTextApiKey
        ? payload.directTextApiKey
        : payload.directApiKey
          ? payload.directApiKey
          : current.directTextApiKey,
      directTextEndpointPath: payload.directTextEndpointPath || current.directTextEndpointPath || API_ENDPOINT_RESPONSES,
      directTextModel: payload.directTextModel || current.directTextModel || payload.directResponsesModel,
      directBaseUrl: payload.directBaseUrl || current.directBaseUrl,
      directApiKey: payload.directApiKey ? payload.directApiKey : current.directApiKey,
      directEndpointPath: payload.directEndpointPath || current.directEndpointPath,
      directImageModel: payload.directImageModel || current.directImageModel,
      directResponsesModel: payload.directResponsesModel || current.directResponsesModel,
      protocolBaseUrl: payload.protocolBaseUrl || current.protocolBaseUrl,
      protocolApiKey: payload.protocolApiKey ? payload.protocolApiKey : current.protocolApiKey,
      protocolImageModel: payload.protocolImageModel || current.protocolImageModel,
      grokBaseUrl: payload.grokBaseUrl || current.grokBaseUrl,
      grokApiKey: payload.grokApiKey ? payload.grokApiKey : current.grokApiKey,
      grokEndpointPath: payload.grokEndpointPath || current.grokEndpointPath,
      grokImageModel: payload.grokImageModel || current.grokImageModel,
      // A saved 0 is meaningful, so only an absent field falls back to current.
      [GENERATION_START_DELAY_FIELD]:
        payload[GENERATION_START_DELAY_FIELD] === undefined || String(payload[GENERATION_START_DELAY_FIELD]).trim() === ""
          ? current[GENERATION_START_DELAY_FIELD]
          : payload[GENERATION_START_DELAY_FIELD],
      [GENERATION_CONCURRENCY_FIELD]:
        payload[GENERATION_CONCURRENCY_FIELD] === undefined || String(payload[GENERATION_CONCURRENCY_FIELD]).trim() === ""
          ? current[GENERATION_CONCURRENCY_FIELD]
          : payload[GENERATION_CONCURRENCY_FIELD],
    },
    {
      preserveRootBaseUrls: {
        baseUrl: payload.baseUrl === undefined,
        directBaseUrl: payload.directBaseUrl === undefined,
        directImageBaseUrl: payload.directImageBaseUrl === undefined,
        directTextBaseUrl: payload.directTextBaseUrl === undefined,
        protocolBaseUrl: payload.protocolBaseUrl === undefined,
        grokBaseUrl: payload.grokBaseUrl === undefined,
      },
    },
  );

  storage?.setItem?.(BROWSER_CONFIG_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function appendBrowserConfigToFormData(formData, readConfig = readBrowserPrivateConfig, overrides = {}) {
  const browserConfig = typeof readConfig === "function" ? readConfig() : readConfig;
  const overrideConfig = overrides && typeof overrides === "object" ? overrides : {};
  const hasOverrides = Object.keys(overrideConfig).length > 0;
  if (!browserConfig && !hasOverrides) {
    return formData;
  }

  const mergedConfig = {
    ...(browserConfig || {}),
    ...overrideConfig,
  };
  // Older callers submit one shared direct channel. Treat that explicit
  // override as a seed for both canonical channels unless the caller already
  // supplied a channel-specific value; saved canonical values must not mask
  // the current UI override.
  if ("directBaseUrl" in overrideConfig) {
    if (!("directImageBaseUrl" in overrideConfig)) mergedConfig.directImageBaseUrl = overrideConfig.directBaseUrl;
    if (!("directTextBaseUrl" in overrideConfig)) mergedConfig.directTextBaseUrl = overrideConfig.directBaseUrl;
  }
  if ("directApiKey" in overrideConfig) {
    if (!("directImageApiKey" in overrideConfig)) mergedConfig.directImageApiKey = overrideConfig.directApiKey;
    if (!("directTextApiKey" in overrideConfig)) mergedConfig.directTextApiKey = overrideConfig.directApiKey;
  }
  if ("directEndpointPath" in overrideConfig) {
    if (!("directImageEndpointPath" in overrideConfig)) mergedConfig.directImageEndpointPath = overrideConfig.directEndpointPath;
    if (!("directTextEndpointPath" in overrideConfig)) mergedConfig.directTextEndpointPath = overrideConfig.directEndpointPath;
  }
  if ("directResponsesModel" in overrideConfig && !("directTextModel" in overrideConfig)) {
    mergedConfig.directTextModel = overrideConfig.directResponsesModel;
  }
  const config = normalizeBrowserPrivateConfig(
    mergedConfig,
    {
      preserveRootBaseUrls: {
        baseUrl: !("baseUrl" in overrideConfig),
        directBaseUrl: !("directBaseUrl" in overrideConfig),
        directImageBaseUrl: !("directImageBaseUrl" in overrideConfig) && !("directBaseUrl" in overrideConfig),
        directTextBaseUrl: !("directTextBaseUrl" in overrideConfig) && !("directBaseUrl" in overrideConfig),
        protocolBaseUrl: !("protocolBaseUrl" in overrideConfig),
        grokBaseUrl: !("grokBaseUrl" in overrideConfig),
      },
    },
  );

  formData.set("baseUrl", config.baseUrl);
  formData.set("apiKey", config.apiKey);
  formData.set("endpointPath", config.endpointPath);
  formData.set("responsesModel", config.responsesModel);
  formData.set("imageToolModel", config.imageToolModel);
  if (config.imageOptions) formData.set("imageOptions", JSON.stringify(config.imageOptions));
  formData.set("includeImageToolModel", String(config.includeImageToolModel));
  formData.set("imageRoute", config.imageRoute);
  formData.set("directImageBaseUrl", config.directImageBaseUrl);
  formData.set("directImageApiKey", config.directImageApiKey);
  formData.set("directImageEndpointPath", config.directImageEndpointPath);
  formData.set("directImageModel", config.directImageModel);
  formData.set("directImageModelMappings", JSON.stringify(config.directImageModelMappings));
  formData.set("directImageStream", String(config.directImageStream));
  formData.set("directTextBaseUrl", config.directTextBaseUrl);
  formData.set("directTextApiKey", config.directTextApiKey);
  formData.set("directTextEndpointPath", config.directTextEndpointPath);
  formData.set("directTextModel", config.directTextModel);
  formData.set("directBaseUrl", config.directBaseUrl);
  formData.set("directApiKey", config.directApiKey);
  formData.set("directEndpointPath", config.directEndpointPath);
  formData.set("directResponsesModel", config.directResponsesModel);
  formData.set("protocolBaseUrl", config.protocolBaseUrl);
  formData.set("protocolApiKey", config.protocolApiKey);
  formData.set("protocolImageModel", config.protocolImageModel);
  formData.set("grokBaseUrl", config.grokBaseUrl);
  formData.set("grokApiKey", config.grokApiKey);
  formData.set("grokEndpointPath", config.grokEndpointPath);
  formData.set("grokImageModel", config.grokImageModel);
  formData.set(GENERATION_START_DELAY_FIELD, String(config[GENERATION_START_DELAY_FIELD]));
  formData.set(GENERATION_CONCURRENCY_FIELD, String(config[GENERATION_CONCURRENCY_FIELD]));
  return formData;
}

export function getBrowserPrivateConfigRequestPayload(readConfig = readBrowserPrivateConfig) {
  const browserConfig = typeof readConfig === "function" ? readConfig() : readConfig;
  return browserConfig
    ? {
        baseUrl: browserConfig.baseUrl,
        apiKey: browserConfig.apiKey,
        endpointPath: browserConfig.endpointPath,
        responsesModel: browserConfig.responsesModel,
        imageToolModel: browserConfig.imageToolModel,
        ...(browserConfig.imageOptions ? { imageOptions: browserConfig.imageOptions } : {}),
        includeImageToolModel: (browserConfig.includeImageToolModel ?? true) === true,
        imageRoute: browserConfig.imageRoute,
        directImageBaseUrl: browserConfig.directImageBaseUrl,
        directImageApiKey: browserConfig.directImageApiKey,
        directImageEndpointPath: browserConfig.directImageEndpointPath,
        directImageModel: browserConfig.directImageModel,
        directImageStream: browserConfig.directImageStream,
        directImageModelMappings: normalizeDirectImageModelMappings(browserConfig.directImageModelMappings),
        directTextBaseUrl: browserConfig.directTextBaseUrl,
        directTextApiKey: browserConfig.directTextApiKey,
        directTextEndpointPath: browserConfig.directTextEndpointPath,
        directTextModel: browserConfig.directTextModel,
        directBaseUrl: browserConfig.directBaseUrl,
        directApiKey: browserConfig.directApiKey,
        directEndpointPath: browserConfig.directEndpointPath,
        directImageModel: browserConfig.directImageModel,
        directResponsesModel: browserConfig.directResponsesModel,
        protocolBaseUrl: browserConfig.protocolBaseUrl,
        protocolApiKey: browserConfig.protocolApiKey,
        protocolImageModel: browserConfig.protocolImageModel,
        grokBaseUrl: browserConfig.grokBaseUrl,
        grokApiKey: browserConfig.grokApiKey,
        grokEndpointPath: browserConfig.grokEndpointPath,
        grokImageModel: browserConfig.grokImageModel,
        [GENERATION_START_DELAY_FIELD]: browserConfig[GENERATION_START_DELAY_FIELD],
        [GENERATION_CONCURRENCY_FIELD]: browserConfig[GENERATION_CONCURRENCY_FIELD],
      }
    : {};
}
