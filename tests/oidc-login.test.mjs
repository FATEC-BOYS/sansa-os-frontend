import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer as net } from "node:net";
import { createServer as https } from "node:https";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";

const APP_ORIGIN = "https://app.sansa.test";
const ID = "sansa-oidc-test";
const SECRET = "fictitious-oidc-test-secret";
const ACR = "sansa-mfa";
const legacy = {authorization:"Basic "+Buffer.from("legacy:legacy-local-test").toString("base64")};
const state = {sub:"operator-test",acr:ACR,code:"",nonce:"",challenge:"",signatureOk:true};

async function provider(t) {
  const dir = mkdtempSync(join(tmpdir(),"sansa-oidc-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const [key,cert] = [join(dir,"test.key"),join(dir,"test.pem")];
  execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN=localhost","-addext","subjectAltName=DNS:localhost,IP:127.0.0.1","-keyout",key,"-out",cert],{stdio:"ignore"});
  const {publicKey,privateKey} = generateKeyPairSync("rsa",{modulusLength:2048});
  const jwk = {...publicKey.export({format:"jwk"}),kid:"fixture",alg:"RS256",use:"sig"};
  const send = (res,result,status=200) => res.writeHead(status,{"Content-Type":"application/json"}).end(JSON.stringify(result));
  const server = https({key:readFileSync(key),cert:readFileSync(cert)},async(req,res)=>{
    if(req.url==="/.well-known/openid-configuration") return send(res,{
      issuer,authorization_endpoint:issuer+"/authorize",token_endpoint:issuer+"/token",jwks_uri:issuer+"/jwks",
      response_types_supported:["code"],grant_types_supported:["authorization_code"],subject_types_supported:["public"],
      id_token_signing_alg_values_supported:["RS256"],token_endpoint_auth_methods_supported:["client_secret_basic"],code_challenge_methods_supported:["S256"],claims_parameter_supported:true
    });
    if(req.url==="/jwks")return send(res,{keys:[jwk]});
    if(req.url!=="/token")return send(res,{},404);
    let body=""; for await(const c of req)body+=c;
    const p=new URLSearchParams(body);
    const header=req.headers.authorization??"";
    const credentials=header.startsWith("Basic ")?Buffer.from(header.slice(6),"base64").toString().split(":").map(v=>decodeURIComponent(v.replaceAll("+"," "))):[];
    if(!state.code || p.get("code")!==state.code || p.get("redirect_uri")!==APP_ORIGIN+"/api/auth/oidc/retorno" || credentials[0]!==ID || credentials[1]!==SECRET || createHash("sha256").update(p.get("code_verifier")??"").digest("base64url")!==state.challenge) return send(res,{error:"invalid_grant"},400);
    state.code="";
    const b64=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
    const now=Math.floor(Date.now()/1000);
    const jwt=b64({alg:"RS256",kid:"fixture"})+"."+b64({iss:issuer,sub:state.sub,aud:ID,exp:now+120,iat:now,auth_time:now,nonce:state.nonce,acr:state.acr});
    const signature=state.signatureOk?sign("RSA-SHA256",Buffer.from(jwt),privateKey).toString("base64url"):Buffer.from("simulated wrong signature").toString("base64url");
    return send(res,{id_token:jwt+"."+signature,access_token:"test-only",token_type:"Bearer",expires_in:120});
  });
  server.listen(0,"127.0.0.1"); await once(server,"listening");
  const issuer="https://127.0.0.1:"+server.address().port;
  t.after(()=>{server.closeAllConnections();server.close();});
  return {issuer,cert};
}

async function app(t, fixture) {
  const portServer=net().listen(0,"127.0.0.1");await once(portServer,"listening");
  const {port}=portServer.address();await new Promise(r=>portServer.close(r));
  const child=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(port)],{
    stdio:["ignore","ignore","inherit"],env:{...process.env,NODE_ENV:"production",SANSA_DASHBOARD_USER:"legacy",SANSA_DASHBOARD_PASSWORD:"legacy-local-test",SANSA_AUTH_MODE:"oidc",SANSA_OIDC_SITE_ORIGIN:APP_ORIGIN,SANSA_OIDC_CLIENT_ID:ID,
    ...(fixture?{NODE_EXTRA_CA_CERTS:fixture.cert,SANSA_OIDC_ISSUER:fixture.issuer,SANSA_OIDC_CLIENT_SECRET:SECRET,SANSA_OIDC_MFA_ACR:ACR,SANSA_OIDC_SESSION_SECRET:"ab".repeat(32),SANSA_OIDC_ROLES_JSON:'{"admin-test":"admin","operator-test":"operador"}'}:{SANSA_OIDC_SESSION_SECRET:""})}
  });
  t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){child.kill();await once(child,"exit");}});
  const request=(path, init={})=>fetch("http://127.0.0.1:"+port+path,
    {...init,redirect:"manual",headers:{host:"app.sansa.test","x-forwarded-proto":"https",...init.headers}});
  for(let i=0;i<60;i++){try{if((await request("/login")).ok)return request;}catch{}await wait(150);}
  throw Error("App de teste indisponível");
}

test("OIDC exige sessão iniciada, ACR de MFA e conta autorizada",async t=>{
  const fixture=await provider(t);
  const request=await app(t,fixture);
  assert.match(await (await request("/login")).text(),/Entrar com minha conta/);
  assert.equal((await request("/api/overview",{headers:legacy})).status,401);
  assert.equal((await request("/api/auth/session",{method:"POST",headers:{origin:APP_ORIGIN}})).status,404);
  const attempt=async({sub="operator-test",acr=ACR,wrongState=false,signatureOk=true}={})=>{
    const step=await request("/api/auth/oidc/iniciar",{method:"POST",headers:{origin:APP_ORIGIN}});
    assert.equal(step.status,303);
    const providerUrl=new URL(step.headers.get("location"));
    assert.equal(providerUrl.origin,fixture.issuer);
    const p=providerUrl.searchParams;
    for(const [key,value] of [["code_challenge_method","S256"],["acr_values",ACR],["prompt","login"]])assert.equal(p.get(key),value);
    const transaction=step.headers.get("set-cookie").split(";")[0];
    Object.assign(state,{sub,acr,nonce:p.get("nonce"),challenge:p.get("code_challenge"),code:crypto.randomUUID(),signatureOk});
    const query=new URLSearchParams({code:state.code,state:wrongState?"wrong-state":p.get("state")});
    return request("/api/auth/oidc/retorno?"+query,{headers:{cookie:transaction}});
  };
  for(const params of [{acr:"password-only"},{sub:"unlisted"},{wrongState:true},{signatureOk:false}]){
    const r=await attempt(params);
    assert.equal(new URL(r.headers.get("location")).search,"?estado=provedor");
    assert.doesNotMatch(r.headers.get("set-cookie"),/sansa_session=/);
  }
  const r=await attempt();
  assert.equal(new URL(r.headers.get("location")).pathname,"/operacao");
  const session=r.headers.getSetCookie().find(c=>c.startsWith("__Host-sansa_session="));
  assert.match(session,/HttpOnly/i); assert.match(session,/Secure/i); assert.match(session,/Max-Age=3600/i);
  const cookie=session.split(";")[0];
  assert.equal((await request("/api/overview",{headers:{cookie}})).status,403);
  assert.match(await (await request("/operacao",{headers:{cookie}})).text(),/Criar rascunho/);
});

test("modo OIDC incompleto não reativa credenciais legadas",async t=>{
  const request=await app(t);
  assert.equal((await request("/api/overview",{headers:legacy})).status,503);
  assert.equal((await request("/api/auth/session",{method:"POST",headers:{origin:APP_ORIGIN}})).status,404);
});
