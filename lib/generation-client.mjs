import {
  GENERATION_REQUEST_RETRY_DELAY_MS,
  getGenerationRequestRetryPlan,
} from "./generation-request-retry.mjs";
import { buildHttpResponseError } from "./http-response-error.mjs";

export function parseSseChunk(chunk) {
  const lines = String(chunk || "")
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

export const TRUNCATED_SSE_STREAM_MESSAGE = "生成连接已中断，最终图未完整接收。请稍后重试，或降低分辨率。";

export function getGenerationReferenceFileForRequest(item) {
  return item?.generationFilePromise || item?.generationFile || item?.file || null;
}

export async function consumeSse(body, onEvent) {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  // A chunk that only exists because the stream ended mid-event is a truncated
  // payload, not malformed protocol. Parsing it raises a raw JSON syntax error
  // that says nothing about the dropped connection, so trailing data reports the
  // interruption instead. Complete chunks keep surfacing real parse failures.
  async function emitChunk(chunk, { isTrailing = false } = {}) {
    const parsed = parseSseChunk(chunk);
    if (!parsed.data || parsed.data === "[DONE]") return;

    let payload;
    try {
      payload = JSON.parse(parsed.data);
    } catch (error) {
      if (isTrailing) {
        throw new Error(TRUNCATED_SSE_STREAM_MESSAGE, { cause: error });
      }
      throw error;
    }

    await onEvent(parsed.eventName, payload);
  }

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      buffer += decoder.decode();
      if (buffer.trim()) await emitChunk(buffer, { isTrailing: true });
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split(/\r?\n\r?\n/);
    buffer = chunks.pop() ?? "";

    for (const chunk of chunks) {
      await emitChunk(chunk);
    }
  }
}

function wait(milliseconds) {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, milliseconds);
  });
}

export async function requestGenerationStream(endpointOrOptions = {}, directOptions = {}) {
  if (typeof endpointOrOptions === "string") {
    const {
      body,
      clientSessionId = "",
      fetchImpl = fetch,
      headers = {},
      method = "POST",
    } = directOptions || {};
    const requestHeaders = { ...headers };
    if (clientSessionId) {
      requestHeaders["x-client-session-id"] = clientSessionId;
    }
    const response = await fetchImpl(endpointOrOptions, {
      method,
      headers: requestHeaders,
      body,
    });
    if (!response.ok || !response.body) {
      throw await buildHttpResponseError(response, "生成请求失败");
    }
    return response;
  }

  const {
    job,
    clientSessionId,
    buildGenerationFormData,
    fetchImpl = fetch,
    retryPlan = getGenerationRequestRetryPlan,
    updateJob = () => {},
    waitMs = wait,
  } = endpointOrOptions || {};
  const body = buildGenerationFormData(job);

  while (true) {
    try {
      const response = await fetchImpl("/api/generate", {
        method: "POST",
        headers: {
          "x-client-session-id": clientSessionId,
        },
        body,
      });

      if (!response.ok || !response.body) {
        throw await buildHttpResponseError(response, "生成请求失败");
      }

      return response;
    } catch (error) {
      const plan = retryPlan({
        error,
        retryCount: job.requestRetryCount || 0,
      });
      if (!plan.shouldRetry) {
        if (plan.retryable && !plan.shouldSurfaceError) {
          return null;
        }
        throw error;
      }

      job.requestRetryCount = plan.nextRetryCount;
      updateJob({
        requestRetryCount: plan.nextRetryCount,
        statusStage: "connecting",
        statusText: plan.message,
      });
      await waitMs(GENERATION_REQUEST_RETRY_DELAY_MS);
    }
  }
}
