import { readCommittedSnapshot, isAuthorizedSnapshotRequest } from "./snapshot-store.mjs";
import { REMOTE_EXECUTION_COMMANDS } from "./remote-command-registry.mjs";
import { REMOTE_VERIFICATION_COMMANDS } from "./verification-command-registry.mjs";
import { executeInFreshContainer, validateContainerExecutionRequest } from "./container-execution-core.mjs";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
});
const exactKeys = (value, keys) => value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).sort().join(",") === [...keys].sort().join(",");
const REQUEST_KEYS = [
  "protocolVersion", "workId", "attemptId", "executionAttempt", "deadlineAt", "commandId",
  "commandDefinitionDigest", "snapshotRef", "snapshotSha256", "env", "timeoutMs",
  "maxOutputBytes", "networkPolicy", "credentialsPolicy",
];

class NgenContainerExecutionBase {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    const pathname = new URL(request.url).pathname;
    if (!await isAuthorizedSnapshotRequest(request, this.env)) return json({ error: "unauthorized" }, 401);
    if (request.method === "GET" && pathname === "/runtime") {
      const imageRef = this.ctx.container?.images?.[this.constructor.imageKey];
      const imageDigest = typeof imageRef === "string" ? imageRef.match(/@sha256:([a-f0-9]{64})$/)?.[1] : null;
      if (!imageDigest) return json({ error: "digest_pinned_image_not_configured" }, 503);
      return json({ providerId: this.constructor.providerId, version: "1.0.0", imageRef, imageDigest });
    }
    if (request.method !== "POST" || pathname !== "/run") return json({ error: "not_found" }, 404);
    const declared = Number(request.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > 32_768) return json({ error: "request_too_large" }, 413);
    let payload;
    try {
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.byteLength > 32_768) return json({ error: "request_too_large" }, 413);
      payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch { return json({ error: "invalid_request" }, 400); }
    if (!exactKeys(payload, REQUEST_KEYS)) return json({ error: "invalid_request_schema" }, 400);
    try { await validateContainerExecutionRequest(payload, this.constructor.commandRegistry); }
    catch (error) { return json({ error: "execution_request_rejected", reason: String(error?.message ?? "invalid_request").slice(0, 1_000) }, 400); }

    const stateKey = "execution-attempt";
    const payloadDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(payload)));
    const payloadHash = [...new Uint8Array(payloadDigest)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const reservation = await this.ctx.blockConcurrencyWhile(async () => {
      const existing = await this.ctx.storage.get(stateKey);
      if (existing) return { accepted: false, existing };
      await this.ctx.storage.put(stateKey, { state: "running", payloadHash, startedAt: Date.now() });
      return { accepted: true };
    });
    if (!reservation.accepted) {
      if (reservation.existing?.state === "completed" && reservation.existing.payloadHash === payloadHash) {
        return json(reservation.existing.result);
      }
      return json({ error: "attempt_already_started_or_outcome_unknown" }, 409);
    }

    try {
      const snapshot = await readCommittedSnapshot(this.env.NGEN_SNAPSHOTS, {
        snapshotRef: payload.snapshotRef, workId: payload.workId, attemptId: payload.attemptId,
      });
      const image = this.ctx.container?.images?.[this.constructor.imageKey];
      if (!image) throw new Error("Digest-pinned execution image is not configured");
      const result = await executeInFreshContainer({
        container: this.ctx.container,
        image,
        request: payload,
        snapshot,
        commandRegistry: this.constructor.commandRegistry,
      });
      const completed = { ...result, workId: payload.workId, attemptId: payload.attemptId };
      await this.ctx.storage.put(stateKey, {
        state: "completed", payloadHash, completedAt: Date.now(), result: completed,
      });
      return json(completed);
    } catch (error) {
      await this.ctx.storage.put(stateKey, {
        state: "inconclusive", payloadHash, failedAt: Date.now(),
        reason: String(error?.message ?? "execution_outcome_unknown").slice(0, 2_000),
      });
      return json({ error: "execution_inconclusive", reason: String(error?.message ?? "unknown").slice(0, 2_000) }, 409);
    }
  }
}

export class NgenExecutionContainer extends NgenContainerExecutionBase {
  static providerId = "cloudflare.do-container";
  static imageKey = "execution";
  static commandRegistry = REMOTE_EXECUTION_COMMANDS;
}

export class NgenVerificationContainer extends NgenContainerExecutionBase {
  static providerId = "cloudflare.verification-container";
  static imageKey = "verification";
  static commandRegistry = REMOTE_VERIFICATION_COMMANDS;
}
