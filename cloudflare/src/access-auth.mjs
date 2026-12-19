const encoder = new TextEncoder();
let cachedKeys = new Map();
let keysExpiresAt = 0;
let keysPromise = null;
function decodePart(value) { const normalized=value.replace(/-/g,"+").replace(/_/g,"/"); const padded=normalized+"=".repeat((4-normalized.length%4)%4); return new Uint8Array([...atob(padded)].map(c=>c.charCodeAt(0))); }
function parsePart(value) { return JSON.parse(new TextDecoder().decode(decodePart(value))); }
async function loadKeys(issuer, fetchImpl) {
 if(cachedKeys.size && Date.now()<keysExpiresAt) return cachedKeys;
 if(!keysPromise) keysPromise=(async()=>{
  const response=await fetchImpl(issuer.replace(/\/$/,"")+"/cdn-cgi/access/certs",{headers:{accept:"application/json"},signal:AbortSignal.timeout(5000)});
  if(!response.ok) throw new Error("access_jwks_unavailable");
  const payload=await response.json(); const next=new Map();
  for(const jwk of payload.keys||[]) if(jwk.kid && jwk.kty==="RSA" && jwk.alg==="RS256") next.set(jwk.kid,await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]));
  if(!next.size) throw new Error("access_jwks_empty"); cachedKeys=next; keysExpiresAt=Date.now()+3600000; return cachedKeys;
 })().finally(()=>{keysPromise=null;});
 return keysPromise;
}
export async function isAuthorizedAccessRequest(request,env,{fetchImpl=fetch,now=Date.now()}={}) {
 const issuer=typeof env.NGEN_ACCESS_ISSUER==="string"?env.NGEN_ACCESS_ISSUER.replace(/\/$/,""):"";
 const audience=env.NGEN_ACCESS_AUD; const email=typeof env.NGEN_ACCESS_EMAIL==="string"?env.NGEN_ACCESS_EMAIL.toLowerCase():"";
 const token=request.headers.get("cf-access-jwt-assertion"); if(!issuer||!audience||!email||!token||token.length>16384) return false;
 const parts=token.split("."); if(parts.length!==3) return false;
 try {
  const header=parsePart(parts[0]); const claims=parsePart(parts[1]);
  if(header.alg!=="RS256"||typeof header.kid!=="string"||claims.iss!==issuer||!Array.isArray(claims.aud)||!claims.aud.includes(audience)) return false;
  if(typeof claims.exp!=="number"||claims.exp<=Math.floor(now/1000)||(typeof claims.nbf==="number"&&claims.nbf>Math.floor(now/1000)+30)) return false;
  if(typeof claims.email!=="string"||claims.email.toLowerCase()!==email) return false;
  const key=(await loadKeys(issuer,fetchImpl)).get(header.kid); if(!key) { keysExpiresAt=0; return false; }
  return await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,decodePart(parts[2]),encoder.encode(parts[0]+"."+parts[1]));
 } catch { return false; }
}