"use strict";

// Direct Node http/https probe for local launcher checks (browser-opener,
// run-records). Unlike global fetch() when NODE_USE_ENV_PROXY=1 is enabled,
// http.request never routes loopback URLs through HTTP_PROXY/HTTPS_PROXY
// (which can stall `waitForFirstPage()` for the entire 30s timeout before
// opening the browser). Using a short autoSelectFamilyAttemptTimeout also
// avoids 2s Windows loopback refusal stalls on dual-stack `localhost`.

// eslint-disable-next-line @typescript-eslint/no-require-imports
const http = require("http");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const https = require("https");

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 5;
const LOOPBACK_FAMILY_TIMEOUT_MS = 100;

function requestOnce(targetUrl, { signal, drainBody }) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch (error) {
      reject(error);
      return;
    }

    const transport = parsed.protocol === "https:" ? https : http;
    let settled = false;
    let responseRef = null;

    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      if (err) reject(err);
      else resolve(value);
    };

    const onAbort = () => {
      const reason = signal?.reason;
      const err = reason && typeof reason === "object" && "name" in reason
        ? reason
        : Object.assign(new Error("The operation was aborted."), { name: "AbortError" });
      responseRef?.destroy();
      req.destroy(err instanceof Error ? err : undefined);
      finish(err);
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }

    const req = transport.request(
      parsed,
      {
        method: "GET",
        agent: false,
        autoSelectFamily: true,
        autoSelectFamilyAttemptTimeout: LOOPBACK_FAMILY_TIMEOUT_MS,
      },
      (res) => {
        responseRef = res;
        const status = res.statusCode ?? 0;
        const location = typeof res.headers.location === "string" ? res.headers.location : undefined;
        if (!drainBody) {
          res.destroy();
          finish(null, { status, location });
          return;
        }
        res.on("error", (err) => finish(err));
        res.on("end", () => finish(null, { status, location }));
        res.on("close", () => {
          if (res.complete) finish(null, { status, location });
          else finish(new Error("Response closed before body completed"));
        });
        res.resume();
      },
    );

    req.on("error", (err) => finish(err));
    signal?.addEventListener("abort", onAbort, { once: true });
    req.end();
  });
}

/**
 * Perform a direct GET request bypassing HTTP_PROXY / NODE_USE_ENV_PROXY.
 * When `followRedirects` is true, follows up to MAX_REDIRECTS 3xx hops and
 * drains the final response body when `drainBody` is true.
 */
async function directHttpGet(url, {
  signal,
  followRedirects = false,
  drainBody = false,
  maxRedirects = MAX_REDIRECTS,
} = {}) {
  let currentUrl = url;
  for (let hops = 0; hops <= maxRedirects; hops += 1) {
    const result = await requestOnce(currentUrl, {
      signal,
      drainBody,
    });
    if (followRedirects && REDIRECT_STATUSES.has(result.status) && result.location) {
      if (hops === maxRedirects) {
        throw new Error(`Too many redirects while probing ${url}`);
      }
      currentUrl = new URL(result.location, currentUrl).toString();
      continue;
    }
    return result;
  }
  return { status: 0 };
}

module.exports = { directHttpGet };
