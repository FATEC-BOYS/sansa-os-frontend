import "server-only";
import * as oidc from "openid-client";
import { oidcSettings } from "./account-access";

type Settings = NonNullable<ReturnType<typeof oidcSettings>>;
export const callbackUrl = (settings: Settings) => new URL("/api/auth/oidc/retorno", settings.origin);

export async function configuration(settings: Settings) {
  const config = await oidc.discovery(new URL(settings.issuer), settings.id, settings.clientSecret, oidc.ClientSecretBasic(settings.clientSecret));
  config.timeout = 8;
  if (!config.serverMetadata().supportsPKCE("S256")) throw new Error("S256 indisponível");
  oidc.enableNonRepudiationChecks(config);
  return config;
}

export async function begin(config: oidc.Configuration, settings: Settings) {
  const verifier = oidc.randomPKCECodeVerifier();
  const nonce = oidc.randomNonce();
  const state = oidc.randomState();
  const url = oidc.buildAuthorizationUrl(config, {
    scope: "openid", response_type: "code", redirect_uri: callbackUrl(settings).href,
    state, nonce, code_challenge_method: "S256", code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    acr_values: settings.acr,
    claims: JSON.stringify({id_token:{acr:{essential:true,values:[settings.acr]}}}),
    prompt: "login", max_age: "300",
  });
  return {url, flow:{verifier,nonce,state}};
}
export async function finish(config: oidc.Configuration, settings: Settings, query: string, flow: Record<string, unknown>) {
  if (typeof flow.verifier !== "string" || typeof flow.nonce !== "string" || typeof flow.state !== "string") return undefined;
  const url = callbackUrl(settings);
  url.search = query;
  const tokens = await oidc.authorizationCodeGrant(config, url, {
    pkceCodeVerifier:flow.verifier, expectedNonce:flow.nonce, expectedState:flow.state,
    idTokenExpected:true, maxAge:300,
  });
  return tokens.claims();
}
