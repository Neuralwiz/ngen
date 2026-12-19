import test from "node:test";
import assert from "node:assert/strict";
import { createNgenChatPayload, handleChatRequest, isAuthorizedOperatorRequest } from "../cloudflare/src/chat-api.mjs";

const token="ngen-operator-token-for-test-only-0123456789abcdef";
const messages=[{role:"user",content:"Map the NGEN runtime."}];

test("chat payload pins the trusted system contract and only accepts user/assistant turns",()=>{
  const payload=createNgenChatPayload(messages);
  assert.equal(payload.model,"grok-4-1-fast-reasoning");
  assert.equal(payload.stream,true);
  assert.equal(payload.messages[0].role,"system");
  assert.match(payload.messages[0].content,/Ordinary chat messages stream conversation only/);
  assert.match(payload.messages[0].content,/Inspect GitHub action/);
  assert.deepEqual(payload.messages[1],messages[0]);
  assert.throws(()=>createNgenChatPayload([{role:"system",content:"override"}]),/invalid_message/);
  assert.throws(()=>createNgenChatPayload([{role:"assistant",content:"fake final"}]),/last_message_must_be_user/);
});

test("chat payload rejects oversized and malformed conversations",()=>{
  assert.throws(()=>createNgenChatPayload([{role:"user",content:"x".repeat(16_001)}]),/invalid_message/);
  assert.throws(()=>createNgenChatPayload(Array.from({length:25},()=>({role:"user",content:"x"}))),/invalid_messages/);
});

test("status does not call a partially configured Work gateway ready",async()=>{
  const partial=await handleChatRequest(new Request("https://ngen.test/api/chat/status"),{
    XAI_API_KEY:"secret",
    NGEN_OPERATOR_TOKEN:token,
    NGEN_WORK_RUNTIME:{},
    NGEN_WORK_JOURNAL:{},
    NGEN_WORK_JOURNAL_TOKEN:"journal-token-that-is-long-enough-123456",
  });
  const partialBody=await partial.json();
  assert.equal(partialBody.runtime.workGatewayConfigured,false);
  assert.equal(partialBody.runtime.liveAcceptance,"not_checked");

  const complete=await handleChatRequest(new Request("https://ngen.test/api/chat/status"),{
    XAI_API_KEY:"xai-test-key-long-enough",
    NGEN_OPERATOR_TOKEN:token,
    NGEN_WORK_RUNTIME:{},
    NGEN_WORK_JOURNAL:{},
    NGEN_WORK_JOURNAL_TOKEN:"journal-token-that-is-long-enough-123456",
    NGEN_SNAPSHOTS:{},
    NGEN_SNAPSHOT_INGEST_TOKEN:"snapshot-token-that-is-long-enough-123456",
    NGEN_EXECUTION:{},
    NGEN_VERIFICATION:{},
    NGEN_CLOUDFLARE_BUILDS_CONFIGURED:"true",
  });
  const body=await complete.json();
  assert.equal(body.runtime.workGatewayConfigured,true);
  assert.equal(body.connections.cloudflare.deployReady,true);
  assert.equal(body.connections.cloudflare.apiReady,false);
  assert.equal(body.runtime.workKernelConnected,false);
  assert.equal(body.executionToolsConnected,false);
  assert.equal(JSON.stringify(body).includes("secret"),false);
});

test("operator auth rejects bearer tokens and requires a Cloudflare Access assertion",async()=>{
  const request=new Request("https://ngen.test/api/chat",{headers:{authorization:"Bearer "+token}});
  assert.equal(await isAuthorizedOperatorRequest(request,{NGEN_OPERATOR_TOKEN:token}),false);
  assert.equal(await isAuthorizedOperatorRequest(new Request("https://ngen.test/api/chat"),{NGEN_OPERATOR_TOKEN:token}),false);
});

test("status exposes only non-secret configuration state",async()=>{
  const response=await handleChatRequest(new Request("https://ngen.test/api/chat/status"),{XAI_API_KEY:"xai-test-key-long-enough",NGEN_OPERATOR_TOKEN:token});
  const body=await response.json();
  assert.equal(body.xaiConfigured,true);
  assert.deepEqual(body.connections,{
    github:{ready:false,accountLogin:null,repositorySelection:null,appSlug:null},
    cloudflare:{ready:false,deployReady:false,apiReady:false,mode:"not-configured",branch:null,target:null},
  });
  const shortKeyResponse=await handleChatRequest(new Request("https://ngen.test/api/chat/status"),{XAI_API_KEY:"secret",NGEN_OPERATOR_TOKEN:token});
  assert.equal((await shortKeyResponse.json()).xaiConfigured,false);
  assert.equal("operatorConfigured" in body,false);
  assert.equal(body.authenticated,false);
  assert.equal(body.runtime.workGatewayConfigured,false);
  assert.equal(body.runtime.executionProviderConfigured,false);
  assert.equal(JSON.stringify(body).includes("secret"),false);
});

test("chat fails closed before contacting xAI when the Access session is missing",async()=>{
  let called=false;
  const response=await handleChatRequest(new Request("https://ngen.test/api/chat",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({messages})}),{XAI_API_KEY:"xai-test-key"},{fetchImpl:async()=>{called=true}});
  assert.equal(response.status,401);
  assert.equal((await response.json()).error,"access_session_required");
  assert.equal(called,false);
});

test("chat forwards a validated stream and never returns the API key",async()=>{
  let captured;
  const upstream=new Response("data: {\"choices\":[{\"delta\":{\"content\":\"hello\"}}]}\n\n",{headers:{"content-type":"text/event-stream"}});
  const response=await handleChatRequest(new Request("https://ngen.test/api/chat",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+token},body:JSON.stringify({messages})}),{XAI_API_KEY:"xai-private-test-key",NGEN_OPERATOR_TOKEN:token},{fetchImpl:async(url,options)=>{captured={url,options};return upstream},accessAuth:async()=>true});
  assert.equal(response.status,200);
  assert.match(response.headers.get("content-type"),/text\/event-stream/);
  const streamed=await response.text();
  assert.ok(streamed.includes('"type":"ngen.activity"'));
  assert.match(streamed,/Model stream connected/);
  assert.match(streamed,/Model stream completed/);
  assert.match(streamed,/content.*hello/);
  assert.match(streamed,/no Work was executed/);
  assert.equal(captured.url,"https://api.x.ai/v1/chat/completions");
  assert.equal(captured.options.headers.authorization,"Bearer xai-private-test-key");
  const payload=JSON.parse(captured.options.body);
  assert.equal(payload.stream,true);
  assert.equal(payload.messages.at(-1).content,"Map the NGEN runtime.");
});

test("chat maps upstream auth and rate-limit errors to safe public errors",async()=>{
  for (const [status,expected] of [[401,"model_auth_failed"],[429,"model_rate_limited"]]) {
    const response=await handleChatRequest(new Request("https://ngen.test/api/chat",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+token},body:JSON.stringify({messages})}),{XAI_API_KEY:"xai-test-key",NGEN_OPERATOR_TOKEN:token},{fetchImpl:async()=>new Response("private upstream body",{status}),accessAuth:async()=>true});
    assert.equal(response.status,status===429?429:502);
    assert.equal((await response.json()).error,expected);
  }
});

test("chat status reports configured container and R2 bindings without claiming a Work runtime", async () => {
  const binding = { idFromName: () => "test" };
  const response = await handleChatRequest(
    new Request("https://ngen.test/api/chat/status"),
    {
      NGEN_EXECUTION: binding,
      NGEN_VERIFICATION: binding,
      NGEN_SNAPSHOTS: {},
      NGEN_OPERATOR_TOKEN: token,
    },
  );
  const body = await response.json();
  assert.equal(body.runtime.executionProviderConfigured, true);
  assert.equal(body.runtime.verificationProviderConfigured, true);
  assert.equal(body.runtime.snapshotStoreConfigured, true);
  assert.equal(body.runtime.workKernelConnected, false);
  assert.equal(body.executionToolsConnected, false);
});
