// Run after npm run build: node --test tests/dashboard-login.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { once } from "node:events";
import { createServer } from "node:net";
import { createServer as mockHttp, request as rawHttp } from "node:http";
import { test } from "node:test";

const user = "sansa-local-test";
const pass = "only-local-fixture-a3e7d9";
const operator = "sansa-operator-test";
const operatorPassword = "operator-local-fixture-aa72";
const auth = { authorization: `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}` };
function location(response) {
  return (response.headers.get("location") ?? "").replace(/^https?:\/\/[^/]+/, "");
}
function form(origin, usuario = user, senha = pass) {
  return { method: "POST", headers: { origin }, body: new URLSearchParams({ usuario, senha }) };
}

async function start(t, configured, backend = "http://127.0.0.1:1") {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const {port} = socket.address();
  await new Promise(resolve => socket.close(resolve));
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)], {
    env: {...process.env, NODE_ENV: "production", SANSA_DASHBOARD_USER: configured ? user : "", SANSA_DASHBOARD_PASSWORD: configured ? pass : "", SANSA_OPERATOR_USER: operator, SANSA_OPERATOR_PASSWORD: operatorPassword, SANSA_BACKEND_URL: backend, SANSA_API_KEY: "local-test-only"},
    stdio: ["ignore", "ignore", "inherit"],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, "exit");
    }
  });
  const origin = `http://127.0.0.1:${port}`;
  const request = (path, init) => fetch(origin + path, { ...init, redirect: "manual" });
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null) throw Error("Next.js encerrou antes do teste");
    try { if ((await request("/login")).ok) return {request, origin}; } catch {}
    await delay(200);
  }
  throw Error("Next.js não iniciou no tempo esperado");
}

test("login estilizado, sessão assinada e proteção do painel", async t => {
  const {request, origin} = await start(t, true);
  const anonymous = await request("/");
  assert.equal(anonymous.status, 307);
  assert.equal(location(anonymous), "/login");
  assert.equal((await request("/", {headers: auth})).status, 307);
  const loginPage = await request("/login");
  assert.match(await loginPage.text(), /Entrar no painel/);
  assert.equal((await request("/sansa-login-art.svg")).status, 200);
  const blockedApi = await request("/api/overview");
  assert.equal(blockedApi.status, 401);
  assert.equal(blockedApi.headers.has("www-authenticate"), false);
  const invalid = await request("/api/auth/session", form(origin, user, "incorrect"));
  assert.equal(location(invalid), "/login?estado=invalido");
  assert.equal(invalid.headers.has("set-cookie"), false);
  assert.match(await (await request("/login?estado=invalido")).text(), /Usuário ou senha incorretos/);
  assert.equal((await request("/api/auth/session", form("https://unrelated.invalid"))).status, 403);

  const valid = await request("/api/auth/session", form(origin));
  assert.equal(valid.status, 303);
  assert.equal(location(valid), "/");
  const header = valid.headers.get("set-cookie");
  assert.match(header, /^__Host-sansa_session=/);
  for (const flag of ["HttpOnly","Secure","SameSite=Strict","Path=/","Max-Age=28800"]) assert.ok(header.toLowerCase().includes(flag.toLowerCase()), flag);
  const cookie = header.split(";")[0];
  const authenticated = await request("/", {headers: {cookie}});
  assert.equal(authenticated.status, 200);
  assert.match(await authenticated.text(), /Sua agência, sob controle/);
  const tampered = cookie.slice(0,-1) + (cookie.endsWith("0") ? "1" : "0");
  assert.equal((await request("/api/overview", {headers: {cookie: tampered}})).status, 401);
  assert.equal((await request("/api/approvals", {method:"POST", headers:{cookie, origin:"https://unrelated.invalid"}})).status, 403);
  assert.notEqual((await request("/api/overview", {headers: auth})).status, 401);
  const logout = await request("/api/auth/logout", {method:"POST", headers:{cookie, origin}});
  assert.equal(location(logout), "/login");
  assert.match(logout.headers.get("set-cookie"), /Max-Age=0/);
  assert.equal((await request("/")).status, 307);
});

test("operador não herda acesso ao painel nem poder de aprovação", async t => {
  const notes = [];
  const fake = mockHttp(async (req,res) => {
    let data = "";
    for await (const chunk of req) data += chunk;
    notes.push({path:req.url, method:req.method, body:JSON.parse(data)});
    res.writeHead(201, {"Content-Type":"application/json"}).end('{"ok":true}');
  });
  fake.listen(0,"127.0.0.1");
  await once(fake,"listening");
  t.after(() => {fake.closeAllConnections(); fake.close();});
  const {request,origin} = await start(t, true, `http://127.0.0.1:${fake.address().port}`);
  const login = await request("/api/auth/session", form(origin, operator, operatorPassword));
  assert.equal(location(login), "/operacao");
  const cookie = login.headers.get("set-cookie").split(";")[0];
  assert.equal(location(await request("/", {headers:{cookie}})), "/operacao");
  assert.match(await (await request("/operacao", {headers:{cookie}})).text(), /Criar rascunho/);
  for (const path of ["/api/overview","/api/whatsapp/conversations","/api/email/inbox"]) {
    assert.equal((await request(path,{headers:{cookie}})).status,403);
  }
  for (const [path,method] of [["/api/approvals","POST"],["/api/approvals/test","PATCH"],["/api/sales/drafts/test","PATCH"],["/api/crm/sync","POST"]]) {
    assert.equal((await request(path,{method,headers:{cookie,origin}})).status,403);
  }
  const draft = await request("/api/operacao/rascunho", {method:"POST", headers:{cookie,origin}, body:new URLSearchParams({titulo:"Nota de teste",resumo:"Para revisar",conteudo:"Conteúdo fictício",status:"approved",channel:"whatsapp"})});
  assert.equal(location(draft), "/operacao?estado=registrado");
  assert.deepEqual(notes,[{path:"/api/approvals",method:"POST",body:{agent:"operations",kind:"internal_note",title:"Nota de teste",summary:"Para revisar",content:"Conteúdo fictício"}}]);
  const actorBasic = `Basic ${Buffer.from(`${operator}:${operatorPassword}`).toString("base64")}`;
  assert.equal((await request("/api/overview",{headers:{authorization:actorBasic}})).status,401);
});

test("produção sem credenciais não libera painel nem API", async t => {
  const {request} = await start(t, false);
  const result = await request("/");
  assert.equal(location(result), "/login?estado=indisponivel");
  assert.match(await (await request("/login")).text(), /O acesso está indisponível/);
  assert.equal((await request("/api/overview")).status, 503);
});

test("redirecionamentos atrás de proxy não expõem a porta interna", async t => {
  const {origin} = await start(t, true);
  const publicOrigin = "https://painel.example.test";
  const publicHost = new URL(publicOrigin).host;
  const visit = (path, data) => new Promise((resolve, reject) => {
    const body = data ? new URLSearchParams(data).toString() : null;
    const req = rawHttp(origin + path, {
      method: body ? "POST" : "GET",
      headers: {
        Host: publicHost,
        "X-Forwarded-Proto": "https",
        ...(body ? {Origin: publicOrigin, "Content-Type": "application/x-www-form-urlencoded", "Content-Length": Buffer.byteLength(body)} : {}),
      },
    }, res => {
      res.resume();
      resolve({status: res.statusCode, location: res.headers.location});
    });
    req.on("error", reject);
    req.end(body);
  });
  const invalid = await visit("/api/auth/session", {usuario:user, senha:"incorrect"});
  assert.deepEqual(invalid,{status:303,location:publicOrigin+"/login?estado=invalido"});
  const valid = await visit("/api/auth/session", {usuario:user,senha:pass});
  assert.deepEqual(valid,{status:303,location:publicOrigin+"/"});
});
