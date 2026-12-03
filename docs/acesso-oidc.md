# SANSA OS: contas individuais, MFA e proteção contra tentativas

A aplicação usa OIDC Authorization Code com PKCE, state, nonce e validação criptográfica do ID token. A autorização permanece no servidor da SANSA e identifica cada pessoa pelo identificador imutável `sub` do provedor, não por e-mail ou nome. O front não recebe mais senhas no modo OIDC, não guarda tokens do provedor no navegador e emite uma sessão assinada de uma hora. Sair remove a sessão local; para nova entrada, o aplicativo pede autenticação interativa novamente.

**Não habilite antes de preparar o provedor.** Configuração incompleta com `SANSA_AUTH_MODE=oidc` bloqueia o acesso e não reativa o login legado nem Basic Auth. O modo legado permanece inalterado quando a opção OIDC está ausente. Integrações automáticas que dependem de Basic Auth do frontend devem ser inventariadas antes da migração; não reutilize credenciais pessoais de MFA em scripts.

## Staging com Keycloak

O arquivo [keycloak-staging-realm.example.json](./keycloak-staging-realm.example.json) é uma configuração de partida para um **realm novo e isolado** no Keycloak 26.8.2. Ele não contém usuários, senhas nem chaves. Substitua as duas URLs `.example.invalid` pelo domínio HTTPS de staging antes de importar. Obtenha ou gere o segredo do cliente nas configurações do Keycloak depois da importação. Nunca importe este modelo sobre um realm ativo e nunca publique `start-dev` na internet. Use domínio e banco separados dos de produção.


1. Use um realm de staging e um cliente OIDC confidencial dedicado, com autenticação de cliente `client_secret_basic`, Standard Flow ativo e PKCE obrigatório (S256). Desative Direct Access Grants, Implicit Flow e Service Accounts para este cliente. Cadastre uma única URI exata: `https://<domínio-staging>/api/auth/oidc/retorno`. Não permita curingas. Restrinja as origens ao domínio de staging.
2. Crie o fluxo do navegador com senha e TOTP obrigatório, incluindo cadastro de OTP para contas novas. Configure um nível de autenticação 2 que só seja obtido depois de completar o TOTP. Mapeie o ACR `sansa-mfa` para esse nível em **ACR to LoA Mapping** e configure-o como **Minimum ACR Value** do cliente. Não mapeie esse ACR para nenhum fluxo de um fator. Confirme que o ID token retorna `acr=sansa-mfa` somente após a segunda etapa.
3. Configure a política em [keycloak-rate-policy.json](./keycloak-rate-policy.json) no realm isolado, pela administração do Keycloak. Em **Realm settings → Security defenses → Brute force detection**, escolha bloqueio temporário, sem bloqueio permanente. A política usa 5 falhas, incremento de 60 segundos, janela de 30 minutos para reiniciar a contagem e espera máxima de 15 minutos. Confira a proteção para falhas de OTP na versão instalada e teste separadamente. Tentativas em intervalo muito curto podem acionar a espera já antes da quinta falha; para verificar especificamente o limiar de cinco, espace os erros por mais de um segundo. Não importe este fragmento como um realm completo.
4. Provisione uma conta distinta por pessoa, sem cadastro público. Ative MFA na conta, recupere o identificador imutável `sub` no provedor e cadastre em `SANSA_OIDC_ROLES_JSON`. Valores permitidos: `admin` e `operador`. Crie pelo menos um admin de staging; mantenha as credenciais e o segredo da sessão apenas no gerenciador de segredos.
5. Preencha os valores indicados em `.env.example` somente no front de staging. Use um segredo diferente por ambiente e confirme o acesso público HTTPS para o domínio exato. Ative `SANSA_AUTH_MODE=oidc` por último.
6. Valide com uma conta fictícia: senha sem TOTP não permite acesso; senha e TOTP válidos para um membro autorizado permitem; um membro sem função é bloqueado; operador não acessa CRM, WhatsApp nem aprovações; logout remove a sessão local; as falhas repetidas acionam a proteção no provedor. Teste 2FA e bloqueio real no provedor antes de produção.

## Operação e limites

- Remover um `sub` da configuração do app ou trocar o segredo após a atualização invalida o acesso correspondente no painel. Ao desligar uma conta, faça a remoção também na configuração do app; apenas desativar no provedor impede novos logins mas não revoga por si só a sessão local de até uma hora.
- O limite de tentativas é executado no provedor de identidade. A aplicação não pode confirmar pela rede que a configuração administrativa de bloqueio foi aplicada. Use monitoramento no provedor e considere controle de tráfego na borda em caso de abuso distribuído. Nenhum segredo ou payload de autenticação deve ser coletado por logs de aplicação.
- Antes de produção: documente recuperação de MFA, mantenha um segundo admin individual, execute os testes em staging e registre o procedimento de rollback. Rollback não deve reativar senha compartilhada para uma equipe já habilitada.

Referências: [Administração do Keycloak](https://www.keycloak.org/docs/latest/server_admin/), [RealmRepresentation](https://www.keycloak.org/docs-api/latest/javadocs/org/keycloak/representations/idm/RealmRepresentation.html), [openid-client](https://github.com/panva/openid-client).

## Validação local com o Keycloak real

A configuração de referência foi exercitada no Keycloak 26.8.2 com HTTPS local, o front SANSA e um banco descartável. O backend de produção não foi conectado. Resultado:

- Uma conta nova precisou cadastrar TOTP antes de receber sessão; uma senha válida sozinha não abriu o painel.
- Admin com TOTP válido entrou no painel; operador chegou à tela de operação e recebeu 403 ao tentar consultar overview ou criar uma aprovação pela API protegida.
- Uma identidade sem papel ficou sem acesso mesmo com TOTP válido. Um TOTP incorreto não gerou sessão.
- Em contas descartáveis separadas, o Keycloak informou bloqueio temporário na quinta falha de senha e, separadamente, na quinta falha de TOTP (erros espaçados por mais de um segundo). Enquanto a conta estava bloqueada, nem a senha correta abriu a próxima etapa.

Ainda é necessário repetir a validação após configurar o provedor hospedado, antes de ativar o modo OIDC em produção.
