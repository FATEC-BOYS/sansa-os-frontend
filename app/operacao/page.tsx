import { accessRole } from "@/lib/sansa-access";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE } from "@/lib/dashboard-auth";
import "../login/login.css";

export default async function OperatorPage({searchParams}: {searchParams: Promise<{estado?: string}>}) {
  const role = await accessRole((await cookies()).get(SESSION_COOKIE)?.value);
  if (!role) redirect("/login");
  const {estado} = await searchParams;
  return (
    <main className="login-stage"><section className="login-frame" aria-labelledby="login-title">
      <header className="login-art" aria-label="SANSA Oficina Digital">
        <span className="login-flourish left" aria-hidden="true">✦</span>
        <span className="login-logo" aria-hidden="true" />
        <span className="login-flourish right" aria-hidden="true">✦</span>
      </header>
      <div className="login-body"><div className="login-inner">
        <p className="login-kicker">SANSA OS · Operação</p>
        <h1 id="login-title">Criar rascunho</h1>
        <p className="login-intro">O rascunho fica pendente de revisão. Nenhuma mensagem é enviada.</p>
        {estado === "registrado" ? <p role="status">Rascunho enviado para revisão.</p> : estado === "erro" ? <p className="login-error" role="alert">Não foi possível registrar o rascunho.</p> : null}
        <form method="post" action="/api/operacao/rascunho" className="draft-form">
          <label>Título<input name="titulo" required minLength={3} maxLength={160} /></label>
          <label>Resumo<input name="resumo" required minLength={5} maxLength={500} /></label>
          <label>Conteúdo<textarea name="conteudo" required minLength={1} maxLength={2000} rows={4} /></label>
          <button className="login-submit" type="submit">Registrar para revisão</button>
        </form>
        <form method="post" action="/api/auth/logout" style={{marginTop:16}}><button type="submit" className="btn-outline small">Sair</button></form>
      </div></div>
    </section></main>
  );
}
