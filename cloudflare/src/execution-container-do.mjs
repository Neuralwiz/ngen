import { readCommittedSnapshot, isAuthorizedProviderRequest } from "./snapshot-store.mjs";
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
const CANCEL_KEYS = ["protocolVersion", "workId", "attemptId", "executionAttempt", "reason"];
const STATE_KEY = "execution-attempt";
const validWorkId = (value) => typeof value === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(value);
const validAttemptId = (value) => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const sameIdentity = (state, payload) => state?.workId === payload.workId &&
  state?.attemptId === payload.attemptId && state?.executionAttempt === payload.executionAttempt;

class NgenContainerExecutionBase {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    const pathname = new URL(request.url).pathname;
    if (!await isAuthorizedProviderRequest(request, this.env, this.constructor.capabilityAudience)) return json({ error: "unauthorized" }, 401);
    if (request.method === "GET" && pathname === "/runtime") {
      const imageRef = this.ctx.container?.images?.[this.constructor.imageKey];
      const imageDigest = typeof imageRef === "string" ? imageRef.match(/@sha256:([a-f0-9]{64})$/)?.[1] : null;
      if (!imageDigest) return json({ error: "digest_pinned_image_not_configured" }, 503);
      return json({ providerId: this.constructor.providerId, version: "1.0.0", imageRef, imageDigest });
    }
    if (request.method === "POST" && pathname === "/cancel") return this.cancel(request);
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

    const payloadDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(payload)));
    const payloadHash = [...new Uint8Array(payloadDigest)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const reservation = await this.ctx.blockConcurrencyWhile(async () => {
      const existing = await this.ctx.storage.get(STATE_KEY);
      if (existing) return { accepted: false, existing };
      await this.ctx.storage.put(STATE_KEY, {
        state: "running",
        workId: payload.workId,
        attemptId: payload.attemptId,
        executionAttempt: payload.executionAttempt,
        payloadHash,
        startedAt: Date.now(),
      });
      return { accepted: true };
    });
    if (!reservation.accepted) {
      if (reservation.existing?.state === "completed" && reservation.existing.payloadHash === payloadHash) {
        return json(reservation.existing.result);
      }
      if (reservation.existing?.state === "cancelled") {
        return json({ error: "execution_cancelled", state: "cancelled" }, 409);
      }
      return json({ error: "attempt_already_started_or_outcome_unknown" }, 409);
    }

    const assertAttemptRunning = async () => {
      const current = await this.ctx.storage.get(STATE_KEY);
      if (!sameIdentity(current, payload) || current.state !== "running") {
        const error = new Error("execution_cancelled_or_fenced");
        error.code = "EXECUTION_CANCELLED";
        throw error;
      }
    };

    try {
      await assertAttemptRunning();
      const snapshot = await readCommittedSnapshot(this.env.NGEN_SNAPSHOTS, {
        snapshotRef: payload.snapshotRef, workId: payload.workId, attemptId: payload.attemptId,
      });
      await assertAttemptRunning();
      const image = this.ctx.container?.images?.[this.constructor.imageKey];
      if (!image) throw new Error("Digest-pinned execution image is not configured");
      const result = await executeInFreshContainer({
        container: this.ctx.container,
        image,
        request: payload,
        snapshot,
        commandRegistry: this.constructor.commandRegistry,
        assertCanContinue: assertAttemptRunning,
      });
      const completed = { ...result, workId: payload.workId, attemptId: payload.attemptId };
      const finalization = await this.ctx.blockConcurrencyWhile(async () => {
        const current = await this.ctx.storage.get(STATE_KEY);
        if (!sameIdentity(current, payload) || current.state !== "running") return { state: current?.state ?? "missing" };
        await this.ctx.storage.put(STATE_KEY, {
          ...current, state: "completed", completedAt: Date.now(), result: completed,
        });
        return { state: "completed", result: completed };
      });
      if (finalization.state !== "completed") {
        if (finalization.state === "cancelled" || finalization.state === "cancel_requested") {
          return json({ error: "execution_cancelled", state: finalization.state }, 409);
        }
        return json({ error: "execution_outcome_inconclusive", state: finalization.state }, 409);
      }
      return json(finalization.result);
    } catch (error) {
      const reason = String(error?.message ?? "execution_outcome_unknown").slice(0, 2_000);
      const outcome = await this.ctx.blockConcurrencyWhile(async () => {
        const current = await this.ctx.storage.get(STATE_KEY);
        if (!sameIdentity(current, payload) || current.state !== "running") {
          return { state: current?.state ?? "missing" };
        }
        await this.ctx.storage.put(STATE_KEY, {
          ...current, state: "inconclusive", failedAt: Date.now(), reason,
        });
        return { state: "inconclusive" };
      });
      if (outcome.state === "cancelled" || outcome.state === "cancel_requested") {
        return json({ error: "execution_cancelled", state: outcome.state }, 409);
      }
      return json({ error: "execution_inconclusive", state: outcome.state, reason }, 409);
    }
  }

  async cancel(request) {
    const declared = Number(request.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > 8_192) return json({ error: "request_too_large" }, 413);
    let payload;
    try {
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.byteLength > 8_192) return json({ error: "request_too_large" }, 413);
      payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch { return json({ error: "invalid_cancel_request" }, 400); }
    if (!exactKeys(payload, CANCEL_KEYS) || payload.protocolVersion !== "ngen.execution.cancel.v1" ||
        !validWorkId(payload.workId) || !validAttemptId(payload.attemptId) ||
        !Number.isSafeInteger(payload.executionAttempt) || payload.executionAttempt < 1 ||
        typeof payload.reason !== "string" || !payload.reason.trim() || payload.reason.length > 256) {
      return json({ error: "invalid_cancel_request_schema" }, 400);
    }

    const reservation = await this.ctx.blockConcurrencyWhile(async () => {
      const current = await this.ctx.storage.get(STATE_KEY);
      if (!current) {
        await this.ctx.storage.put(STATE_KEY, {
          state: "cancel_requested",
          workId: payload.workId,
          attemptId: payload.attemptId,
          executionAttempt: payload.executionAttempt,
          cancelReason: payload.reason,
          cancelRequestedAt: Date.now(),
          cancelledBeforeStart: true,
          containerDestroyed: false,
        });
        return { kind: "cancel_requested" };
      }
      if (!sameIdentity(current, payload)) return { kind: "identity_mismatch" };
      if (current.state === "completed") return { kind: "already_completed" };
      if (current.state === "cancelled" && current.containerDestroyed === true) return { kind: "already_cancelled", cancelledBeforeStart: current.cancelledBeforeStart === true };
      if (!["running", "cancel_requested", "cancelled", "inconclusive"].includes(current.state)) return { kind: "invalid_state" };
      await this.ctx.storage.put(STATE_KEY, {
        ...current,
        state: "cancel_requested",
        priorOutcomeUnknown: current.state === "inconclusive" || current.priorOutcomeUnknown === true,
        cancelReason: payload.reason,
        cancelRequestedAt: current.cancelRequestedAt ?? Date.now(),
      });
      return { kind: "cancel_requested" };
    });

    if (reservation.kind === "already_cancelled") {
      return json({
        status: "already_cancelled",
        workId: payload.workId,
        attemptId: payload.attemptId,
        executionAttempt: payload.executionAttempt,
        containerDestroyed: true,
      });
    }
    if (reservation.kind === "already_completed") return json({ error: "attempt_already_completed" }, 409);
    if (reservation.kind === "already_inconclusive") return json({ error: "attempt_outcome_inconclusive" }, 409);
    if (reservation.kind !== "cancel_requested") return json({ error: reservation.kind }, 409);

    let destroyError = null;
    let destroyed = false;
    try {
      if (!this.ctx.container || typeof this.ctx.container.destroy !== "function" ||
          typeof this.ctx.container.inspect !== "function") {
        throw new Error("container_destroy_api_unavailable");
      }
      await this.ctx.container.destroy("ngen-proof-then-stop");
      destroyed = (await this.ctx.container.inspect()) === null;
    } catch (error) {
      destroyError = String(error?.message ?? "container_destroy_failed").slice(0, 1_000);
      try { destroyed = (await this.ctx.container?.inspect?.()) === null; } catch { destroyed = false; }
    }

    const finalization = await this.ctx.blockConcurrencyWhile(async () => {
      const current = await this.ctx.storage.get(STATE_KEY);
      if (!sameIdentity(current, payload)) return { state: "identity_mismatch" };
      if (current.state === "completed") return { state: "completed" };
      if (current.state === "cancelled" && current.containerDestroyed === true) return { state: "cancelled" };
      const priorOutcomeUnknown = current.priorOutcomeUnknown === true;
      const state = destroyed && !priorOutcomeUnknown ? "cancelled" : "inconclusive";
      await this.ctx.storage.put(STATE_KEY, {
        ...current,
        state,
        containerDestroyed: destroyed,
        cancelledAt: destroyed ? Date.now() : null,
        cancelError: destroyError,
      });
      return { state, priorOutcomeUnknown, containerDestroyed: destroyed, cancelledBeforeStart: current.cancelledBeforeStart === true };
    });
    if (finalization.state === "cancelled") {
      return json({
        status: finalization.cancelledBeforeStart ? "cancelled_before_start" : "cancelled",
        workId: payload.workId,
        attemptId: payload.attemptId,
        executionAttempt: payload.executionAttempt,
        containerDestroyed: true,
      });
    }
    if (finalization.state === "inconclusive" && finalization.containerDestroyed) {
      return json({
        status: "stopped_outcome_unknown",
        workId: payload.workId,
        attemptId: payload.attemptId,
        executionAttempt: payload.executionAttempt,
        containerDestroyed: true,
      });
    }
    return json({
      error: "cancellation_unconfirmed",
      state: finalization.state,
      containerDestroyed: false,
      reason: destroyError ?? "container_teardown_not_confirmed",
    }, 409);
  }
}

export class NgenExecutionContainer extends NgenContainerExecutionBase {
  static capabilityAudience = "execution-provider";
  static providerId = "cloudflare.do-container";
  static imageKey = "execution";
  static commandRegistry = REMOTE_EXECUTION_COMMANDS;
}

export class NgenVerificationContainer extends NgenContainerExecutionBase {
  static capabilityAudience = "verification-provider";
  static providerId = "cloudflare.verification-container";
  static imageKey = "verification";
  static commandRegistry = REMOTE_VERIFICATION_COMMANDS;
}
