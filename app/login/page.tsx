import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { landing, SESSION_COOKIE } from "@/lib/dashboard-auth";
import { oidcMode } from "@/lib/account-access";
import { accessConfigured, accessRole } from "@/lib/sansa-access";
import PasswordField from "./password-field";
import "./login.css";

export const metadata: Metadata = { title: "Entrar · SANSA OS", robots: { index: false, follow: false } };

export default async function LoginPage({searchParams}: {searchParams: Promise<{estado?: string}>}) {
  const federated = oidcMode();
  const {estado} = await searchParams;
  const session = (await cookies()).get(SESSION_COOKIE)?.value;
  const role = await accessRole(session);
  if (role) redirect(landing(role));
  const unavailable = !accessConfigured();
  return (
    <main className="login-stage">
      <section className="login-frame" aria-labelledby="login-title">
        <header className="login-art" aria-label="SANSA Oficina Digital">
          <span className="login-flourish left" aria-hidden="true">✦</span>
          <span className="login-logo" aria-hidden="true" />
          <span className="login-flourish right" aria-hidden="true">✦</span>
        </header>
        <div className="login-body">
          <div className="login-inner">
            <p className="login-kicker"><span aria-hidden="true">✦</span> SANSA OS · Área interna</p>
            <h1 id="login-title">Entrar no painel</h1>
            <p className="login-intro">Atendimento, aprovações e atividade da oficina num só lugar.</p>
            {unavailable ? <p className="login-error" role="status">O acesso está indisponível no momento.</p> : estado === "invalido" ? <p className="login-error" role="alert">Usuário ou senha incorretos. Tente novamente.</p> : estado === "provedor" ? <p className="login-error" role="alert">Não foi possível confirmar seu acesso. Tente novamente ou fale com quem administra seu acesso.</p> : null}
            {federated ? <form method="post" action="/api/auth/oidc/iniciar"><button className="login-submit" type="submit" disabled={unavailable}>Entrar com minha conta</button></form> : <form method="post" action="/api/auth/session">
              <div className="login-field">
                <label htmlFor="sansa-user">Usuário</label>
                <input id="sansa-user" name="usuario" autoComplete="username" autoCapitalize="none" spellCheck={false} required disabled={unavailable} />
              </div>
              <PasswordField disabled={unavailable} />
              <button className="login-submit" type="submit" disabled={unavailable}>Entrar</button>
            </form>}
          </div>
        </div>
      </section>
      <footer className="login-footer"><span aria-hidden="true">✦</span> Oficina Digital · SANSA OS</footer>
    </main>
  );
}
