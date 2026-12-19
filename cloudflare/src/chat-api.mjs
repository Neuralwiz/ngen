const MAX_REQUEST_BYTES = 64_000;
const MAX_MESSAGES = 24;
const MAX_MESSAGE_CHARS = 16_000;
const DEFAULT_MODEL = "grok-4-1-fast-reasoning";
const SYSTEM_PROMPT = [
  "You are NGEN, the operator-facing assistant for an evidence-first autonomous engineering system.",
  "Be direct, technically rigorous, collaborative and transparent. Explain the current step in plain language.",
  "Do not reveal hidden chain-of-thought. Instead provide concise rationale, intended actions, decisions, uncertainty and evidence.",
  "Never claim that code was changed, tests were run, a repository was inspected, a vulnerability was reproduced, or a deployment occurred unless a connected tool returned a verifiable receipt for that exact action.",
  "Ordinary chat messages stream conversation only; they do not themselves create Work jobs. The console has a separate Inspect GitHub action that prepares a commit-pinned, read-only source review and requires explicit operator approval before materialization. A separate execution-approval API exists but is not yet exposed in the console. Do not claim repository code ran, tests ran, patches were applied, or a PR was published unless the corresponding runtime returns a verifiable receipt. GitHub writes and publication are disabled.",
  "For security research, stay within explicitly authorized scope. Prefer synthetic fixtures and read-only probes. Never assist unauthorized access, data exfiltration or destructive testing.",
  "When useful, structure answers as: objective, next steps, current status, evidence needed, risks. Avoid generic progress theatre."
].join("\n");

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
});

async function digest(value) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

async function equalSecret(expected, supplied) {
  if (typeof expected !== "string" || expected.length < 32 || typeof supplied !== "string" || !supplied) return false;
  const [a,b] = await Promise.all([digest(expected),digest(supplied)]);
  let diff=0;
  for(let i=0;i<a.length;i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function isAuthorizedOperatorRequest(request, env) {
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i,"") ?? "";
  return equalSecret(env.NGEN_OPERATOR_TOKEN,supplied);
}

export function validateChatMessages(messages) {
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > MAX_MESSAGES) {
    throw new Error("invalid_messages");
  }
  let bytes=0;
  for (const message of messages) {
    if (!message || typeof message !== "object" || Array.isArray(message) ||
        !["user","assistant"].includes(message.role) || typeof message.content !== "string" ||
        message.content.length < 1 || message.content.length > MAX_MESSAGE_CHARS) {
      throw new Error("invalid_message");
    }
    bytes += new TextEncoder().encode(message.content).byteLength;
    if (bytes > MAX_REQUEST_BYTES) throw new Error("request_too_large");
  }
  if (messages.at(-1)?.role !== "user") throw new Error("last_message_must_be_user");
  return messages.map(({role,content})=>({role,content}));
}

export function createNgenChatPayload(messages, model = DEFAULT_MODEL) {
  const safeMessages=validateChatMessages(messages);
  const payload={
    model,
    messages:[{role:"system",content:SYSTEM_PROMPT},...safeMessages],
    stream:true,
    temperature:0.2,
    max_tokens:2400,
  };
  if(new TextEncoder().encode(JSON.stringify(payload)).byteLength>MAX_REQUEST_BYTES) throw new Error("request_too_large");
  return payload;
}

export async function handleChatRequest(request, env, { fetchImpl = fetch } = {}) {
  const url = new URL(request.url);
  if (url.pathname === "/api/chat/status" && request.method === "GET") {
    const supplied = request.headers.get("authorization");
    const authorized = supplied ? await isAuthorizedOperatorRequest(request,env) : false;
    if (supplied && !authorized) {
      const configured=typeof env.NGEN_OPERATOR_TOKEN === "string" && env.NGEN_OPERATOR_TOKEN.length >= 32;
      return json({error:configured?"unauthorized":"operator_auth_not_configured"},configured?401:503);
    }
    return json({
      service:"NGEN",
      modelLabel:"Grok · xAI",
      model:env.XAI_MODEL || DEFAULT_MODEL,
      xaiConfigured:typeof env.XAI_API_KEY === "string" && env.XAI_API_KEY.length >= 16,
      operatorConfigured:typeof env.NGEN_OPERATOR_TOKEN === "string" && env.NGEN_OPERATOR_TOKEN.length >= 32,
      authenticated:authorized,
      executionToolsConnected:false,
      runtime:{
        // Configuration is not proof of a live runtime. Keep readiness separate
        // from the successful health/acceptance checks performed by a Work run.
        workGatewayConfigured:Boolean(
          env.NGEN_WORK_RUNTIME && env.NGEN_WORK_JOURNAL && env.NGEN_SNAPSHOTS &&
          env.NGEN_EXECUTION && env.NGEN_VERIFICATION &&
          typeof env.NGEN_OPERATOR_TOKEN === "string" && env.NGEN_OPERATOR_TOKEN.length >= 32 &&
          typeof env.NGEN_WORK_JOURNAL_TOKEN === "string" && env.NGEN_WORK_JOURNAL_TOKEN.length >= 32 &&
          typeof env.NGEN_SNAPSHOT_INGEST_TOKEN === "string" && env.NGEN_SNAPSHOT_INGEST_TOKEN.length >= 32 &&
          typeof env.XAI_API_KEY === "string" && env.XAI_API_KEY.length >= 16
        ),
        workKernelConnected:false,
        executionProviderConfigured:Boolean(env.NGEN_EXECUTION),
        verificationProviderConfigured:Boolean(env.NGEN_VERIFICATION),
        snapshotStoreConfigured:Boolean(env.NGEN_SNAPSHOTS && typeof env.NGEN_SNAPSHOT_INGEST_TOKEN === "string" && env.NGEN_SNAPSHOT_INGEST_TOKEN.length >= 32),
        liveAcceptance:"not_checked",
      },
    });
  }
  if (url.pathname !== "/api/chat" || request.method !== "POST") return null;
  if (!await isAuthorizedOperatorRequest(request,env)) {
    const configured=typeof env.NGEN_OPERATOR_TOKEN === "string" && env.NGEN_OPERATOR_TOKEN.length >= 32;
    return json({error:configured?"unauthorized":"operator_auth_not_configured"},configured?401:503);
  }
  if (typeof env.XAI_API_KEY !== "string" || !env.XAI_API_KEY) return json({error:"model_not_configured"},503);
  const declared=Number(request.headers.get("content-length"));
  if(Number.isFinite(declared)&&declared>MAX_REQUEST_BYTES) return json({error:"request_too_large"},413);
  let body;
  try {
    const bytes=new Uint8Array(await request.arrayBuffer());
    if(bytes.byteLength>MAX_REQUEST_BYTES) return json({error:"request_too_large"},413);
    body=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  } catch { return json({error:"invalid_json"},400); }
  let payload;
  try { payload=createNgenChatPayload(body?.messages,env.XAI_MODEL||DEFAULT_MODEL); }
  catch(error) {
    const message=String(error?.message||"invalid_request");
    return json({error:message==="request_too_large"?"request_too_large":"invalid_chat_request"},message==="request_too_large"?413:400);
  }
  let upstream;
  try {
    upstream=await fetchImpl("https://api.x.ai/v1/chat/completions",{
      method:"POST",
      headers:{
        authorization:"Bearer "+env.XAI_API_KEY,
        "content-type":"application/json",
        accept:"text/event-stream",
      },
      body:JSON.stringify(payload),
      signal:AbortSignal.any([request.signal,AbortSignal.timeout(90_000)]),
    });
  } catch(error) {
    return json({error:error?.name==="TimeoutError"?"model_timeout":"model_upstream_unavailable"},502);
  }
  if(!upstream.ok) {
    try{await upstream.body?.cancel()}catch{}
    const status=upstream.status===401?502:upstream.status===429?429:502;
    return json({error:upstream.status===401?"model_auth_failed":upstream.status===429?"model_rate_limited":"model_upstream_failed"},status);
  }
  if(!upstream.body) return json({error:"model_response_empty"},502);
  const encoder = new TextEncoder();
  const activityFrame = (title, detail, state = "done") => encoder.encode(
    `data: ${JSON.stringify({ type: "ngen.activity", title, detail, state })}\n\n`,
  );
  let reader;
  let ended = false;
  const stream = new ReadableStream({
    start(controller) {
      reader = upstream.body.getReader();
      controller.enqueue(activityFrame(
        "Model stream connected",
        "The Worker received the xAI response headers. Response chunks are now forwarded to the chat.",
        "done",
      ));
    },
    async pull(controller) {
      if (ended) return;
      try {
        const { done, value } = await reader.read();
        if (done) {
          ended = true;
          controller.enqueue(activityFrame(
            "Model stream completed",
            "The upstream response ended. This confirms a chat response only; no Work was executed.",
            "done",
          ));
          controller.close();
          reader.releaseLock();
          return;
        }
        controller.enqueue(value);
      } catch (error) {
        ended = true;
        controller.error(error);
        try { reader.releaseLock(); } catch { /* stream is already closed */ }
      }
    },
    async cancel(reason) {
      ended = true;
      try { await reader?.cancel(reason); } catch { /* upstream cancellation is best-effort */ }
    },
  });
  return new Response(stream,{
    status:200,
    headers:{
      "content-type":"text/event-stream; charset=utf-8",
      "cache-control":"no-store, no-transform",
      "x-content-type-options":"nosniff",
      "x-accel-buffering":"no",
    },
  });
}
