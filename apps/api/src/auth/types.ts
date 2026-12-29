export interface AuthUser {
  id: string;
  email: string;
  name: string;
  /** Papel global opcional (`users.role_id`). */
  globalRoleId: string | null;
  /** Permissões efetivas na equipe ativa; vazio até o middleware de equipe (negado por padrão). */
  permissions: readonly string[];
  phone: string | null;
  participatesInRotation: boolean;
  remindersEnabled: boolean;
  /** Usuário da master key (acesso de bootstrap definido por variáveis de ambiente). */
  isMaster: boolean;
  /** Presente quando a requisição veio por token de API. */
  apiToken?: {
    /** Limite do token pessoal; ausente no token antigo, que age pelo papel da conta de serviço. */
    scope?: ApiTokenScope;
  };
}

export interface ApiTokenScope {
  /** Papel global do dono, considerado só dentro do limite do token. */
  globalRoleId: string | null;
  permissions: readonly string[];
  teamIds: readonly string[];
}

export interface AuthVariables {
  user: AuthUser | null;
  /** Equipe ativa da requisição (header X-Team-Id); null quando o usuário não tem equipe. */
  teamId: string | null;
}

export interface AuthEnv {
  Variables: AuthVariables;
}

export interface OidcOptions {
  issuer?: string | undefined;
  clientId?: string | undefined;
  clientSecret?: string | undefined;
  redirectUri?: string | undefined;
}

/** Credenciais da master key; ausente = login master desabilitado. */
export interface MasterKeyOptions {
  username: string;
  password: string;
}

export interface AuthOptions {
  appBaseUrl: string;
  cookieSecure: boolean;
  sessionTtlSeconds: number;
  oidc: OidcOptions;
  master?: MasterKeyOptions | undefined;
}

export interface SessionCookieOptions {
  secure: boolean;
}
