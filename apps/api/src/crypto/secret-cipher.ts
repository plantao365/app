import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Criptografia de segredos em repouso (credenciais, tokens): AES-256-GCM com envelope.
 *
 * - Cada valor ganha uma chave de dados (DEK) aleatória; a DEK é cifrada pela chave mestra (KEK).
 * - O contexto (AAD) amarra o blob a quem o guardou: copiar o blob para outra linha ou coluna
 *   falha na verificação da tag. A versão da KEK entra na AAD.
 * - A KEK vem de `ENCRYPTION_KEY="1:<base64 de 32 bytes>[,2:<...>]"`. A maior versão cifra; as
 *   demais só decifram (rotação sem perder dados antigos).
 *
 * Formato: `v1.<versão da KEK>.<DEK cifrada (iv|tag|dado)>.<valor cifrado (iv|tag|dado)>`, em base64url.
 */

const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const FORMAT = 'v1';
const ENV_NAME = 'ENCRYPTION_KEY';

/** Contexto autenticado: partes que identificam o dono do segredo (ex.: `[teamId, 'api_key']`). */
export type SecretContext = readonly [string, ...string[]];

export interface SecretCipher {
  encrypt(plaintext: string, context: SecretContext): string;
  decrypt(blob: string, context: SecretContext): string;
  /** Versão da KEK que cifra novos valores. */
  readonly currentVersion: number;
  /** Versão da KEK usada num blob (para saber o que precisa de re-cifragem). */
  versionOf(blob: string): number | null;
}

/** Chave ausente ou inválida; nunca inclui o valor da chave na mensagem. */
export class SecretConfigError extends Error {}

/** Lê o chaveiro de `ENCRYPTION_KEY`; lança se ausente ou fraco. */
export function parseKeyring(raw: string | undefined): Map<number, Buffer> {
  if (!raw?.trim()) throw new SecretConfigError(`${ENV_NAME} não configurada.`);
  const keys = new Map<number, Buffer>();
  for (const entry of raw.split(',')) {
    const [version, material, ...rest] = entry.trim().split(':');
    const n = Number(version);
    if (!Number.isInteger(n) || n < 1 || !material || rest.length > 0) {
      throw new SecretConfigError(`${ENV_NAME} inválida: use "<versão>:<base64>[,...]".`);
    }
    const key = Buffer.from(material, 'base64');
    if (key.length !== KEY_BYTES) {
      throw new SecretConfigError(`${ENV_NAME} v${n} deve ter ${KEY_BYTES} bytes (base64).`);
    }
    if (keys.has(n)) throw new SecretConfigError(`${ENV_NAME} v${n} repetida.`);
    keys.set(n, key);
  }
  return keys;
}

const aad = (context: SecretContext, version: number) => {
  if (context.length === 0 || context.some((p) => p === '' || p.includes('|'))) {
    throw new Error('context_invalid');
  }
  return Buffer.from(`${context.join('|')}|${version}`, 'utf8');
};

const seal = (key: Buffer, data: Buffer, ad: Buffer): Buffer => {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(ad);
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
};

const open = (key: Buffer, sealed: Buffer, ad: Buffer): Buffer => {
  if (sealed.length < IV_BYTES + TAG_BYTES) throw new Error('blob_invalid');
  const iv = sealed.subarray(0, IV_BYTES);
  const tag = sealed.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const body = sealed.subarray(IV_BYTES + TAG_BYTES);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(ad);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]);
};

export function createSecretCipher(keyring: Map<number, Buffer>): SecretCipher {
  if (keyring.size === 0) throw new SecretConfigError(`${ENV_NAME} sem chaves.`);
  const currentVersion = Math.max(...keyring.keys());
  const parse = (blob: string) => {
    const [format, version, wrapped, value, ...rest] = blob.split('.');
    const n = Number(version);
    if (format !== FORMAT || !Number.isInteger(n) || !wrapped || !value || rest.length > 0) {
      throw new Error('blob_invalid');
    }
    return { version: n, wrapped, value };
  };

  return {
    currentVersion,
    versionOf(blob) {
      try {
        return parse(blob).version;
      } catch {
        return null;
      }
    },
    encrypt(plaintext, context) {
      const kek = keyring.get(currentVersion)!;
      const dek = randomBytes(KEY_BYTES);
      const ad = aad(context, currentVersion);
      const value = seal(dek, Buffer.from(plaintext, 'utf8'), ad);
      const wrapped = seal(kek, dek, ad);
      dek.fill(0);
      return [
        FORMAT,
        currentVersion,
        wrapped.toString('base64url'),
        value.toString('base64url'),
      ].join('.');
    },
    decrypt(blob, context) {
      const { version, wrapped, value } = parse(blob);
      const kek = keyring.get(version);
      if (!kek) throw new Error('kek_version_unknown');
      const ad = aad(context, version);
      const dek = open(kek, Buffer.from(wrapped, 'base64url'), ad);
      try {
        return open(dek, Buffer.from(value, 'base64url'), ad).toString('utf8');
      } finally {
        dek.fill(0);
      }
    },
  };
}

/** Cifra indisponível (chave não configurada): `encrypt`/`decrypt` lançam `encryption_unavailable`. */
export const unavailableCipher: SecretCipher = {
  currentVersion: 0,
  versionOf: () => null,
  encrypt() {
    throw new SecretConfigError('encryption_unavailable');
  },
  decrypt() {
    throw new SecretConfigError('encryption_unavailable');
  },
};

/** Mascara para exibir na tela: nunca devolve o valor, só o fim. */
export const maskSecret = (plaintext: string): string =>
  plaintext.length <= 4 ? '••••' : `••••${plaintext.slice(-4)}`;
