import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  createSecretCipher,
  maskSecret,
  parseKeyring,
  SecretConfigError,
  unavailableCipher,
} from './index.js';

const key = () => randomBytes(32).toString('base64');
const ctx = ['team-1', 'api_key'] as const;

describe('parseKeyring', () => {
  it('rejeita chave ausente, curta, malformada ou repetida', () => {
    expect(() => parseKeyring(undefined)).toThrow(SecretConfigError);
    expect(() => parseKeyring('1:' + randomBytes(16).toString('base64'))).toThrow(
      SecretConfigError,
    );
    expect(() => parseKeyring('abc')).toThrow(SecretConfigError);
    expect(() => parseKeyring(`1:${key()},1:${key()}`)).toThrow(SecretConfigError);
  });

  it('não vaza o valor da chave na mensagem de erro', () => {
    const short = randomBytes(16).toString('base64');
    let message = '';
    try {
      parseKeyring(`1:${short}`);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).not.toBe('');
    expect(message).not.toContain(short);
  });

  it('aceita várias versões', () => {
    expect([...parseKeyring(`1:${key()},2:${key()}`).keys()]).toEqual([1, 2]);
  });
});

describe('createSecretCipher', () => {
  const cipher = createSecretCipher(parseKeyring(`1:${key()}`));

  it('cifra e decifra no mesmo contexto, sem expor o texto', () => {
    const blob = cipher.encrypt('sk-super-secreta', ctx);
    expect(blob).not.toContain('sk-super-secreta');
    expect(cipher.decrypt(blob, ctx)).toBe('sk-super-secreta');
  });

  it('gera blobs diferentes para o mesmo texto', () => {
    expect(cipher.encrypt('x', ctx)).not.toBe(cipher.encrypt('x', ctx));
  });

  it('falha ao decifrar em outro contexto', () => {
    const blob = cipher.encrypt('segredo', ctx);
    expect(() => cipher.decrypt(blob, ['team-2', 'api_key'])).toThrow();
    expect(() => cipher.decrypt(blob, ['team-1', 'routing_key'])).toThrow();
  });

  it('rejeita contexto vazio ou com separador', () => {
    expect(() => cipher.encrypt('x', ['a|b'])).toThrow('context_invalid');
    expect(() => cipher.encrypt('x', [''])).toThrow('context_invalid');
  });

  it('detecta blob adulterado ou inválido', () => {
    const [f, v, wrapped, value] = cipher.encrypt('segredo', ctx).split('.');
    const flipped = value!.startsWith('A') ? `B${value!.slice(1)}` : `A${value!.slice(1)}`;
    expect(() => cipher.decrypt([f, v, wrapped, flipped].join('.'), ctx)).toThrow();
    expect(() => cipher.decrypt('lixo', ctx)).toThrow('blob_invalid');
  });

  it('rotação: cifra com a maior versão e ainda decifra a antiga', () => {
    const k1 = key();
    const old = createSecretCipher(parseKeyring(`1:${k1}`)).encrypt('antigo', ctx);
    const rotated = createSecretCipher(parseKeyring(`1:${k1},2:${key()}`));
    expect(rotated.currentVersion).toBe(2);
    expect(rotated.versionOf(old)).toBe(1);
    expect(rotated.decrypt(old, ctx)).toBe('antigo');
    expect(rotated.versionOf(rotated.encrypt('novo', ctx))).toBe(2);
  });

  it('recusa blob de versão de chave desconhecida', () => {
    const old = createSecretCipher(parseKeyring(`1:${key()}`)).encrypt('x', ctx);
    expect(() => createSecretCipher(parseKeyring(`2:${key()}`)).decrypt(old, ctx)).toThrow(
      'kek_version_unknown',
    );
  });
});

describe('unavailableCipher', () => {
  it('lança encryption_unavailable', () => {
    expect(() => unavailableCipher.encrypt('x', ctx)).toThrow('encryption_unavailable');
    expect(() => unavailableCipher.decrypt('x', ctx)).toThrow('encryption_unavailable');
  });
});

describe('maskSecret', () => {
  it('mostra só os 4 últimos', () => {
    expect(maskSecret('abcdefgh')).toBe('••••efgh');
    expect(maskSecret('abc')).toBe('••••');
  });
});
