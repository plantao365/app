import { describe, expect, it } from 'vitest';
import { checkAppRange, parseAppVersion, satisfiesAppRange } from './app-range.js';

describe('faixa de versões do app', () => {
  it('aceita comparadores combinados e caret', () => {
    expect(satisfiesAppRange('>=1.33.0 <2.0.0', '1.33.0')).toBe(true);
    expect(satisfiesAppRange('>=1.33.0 <2.0.0', '1.99.4')).toBe(true);
    expect(satisfiesAppRange('>=1.33.0 <2.0.0', '1.32.9')).toBe(false);
    expect(satisfiesAppRange('>=1.33.0 <2.0.0', '2.0.0')).toBe(false);
    expect(satisfiesAppRange('^1.33.0', '1.40.0')).toBe(true);
    expect(satisfiesAppRange('^1.33.0', '2.0.0')).toBe(false);
    expect(satisfiesAppRange('^0.3.1', '0.3.9')).toBe(true);
    expect(satisfiesAppRange('^0.3.1', '0.4.0')).toBe(false);
    expect(satisfiesAppRange('1.2.3', '1.2.3')).toBe(true);
    expect(satisfiesAppRange('>1.2.3', '1.2.3')).toBe(false);
    expect(satisfiesAppRange('<=1.2.3', '1.2.3')).toBe(true);
  });

  it('ignora o sufixo de pré-lançamento da versão do app', () => {
    expect(parseAppVersion('1.33.0-rc.4')).toEqual([1, 33, 0]);
    expect(satisfiesAppRange('>=1.33.0', '1.33.0-rc.1')).toBe(true);
  });

  it('faixa ou versão inválida nunca satisfaz', () => {
    expect(satisfiesAppRange('lixo', '1.0.0')).toBe(false);
    expect(satisfiesAppRange('>=1.0.0', 'x')).toBe(false);
    expect(checkAppRange('>=1.0.0 <2.0.0')).toBeNull();
    expect(checkAppRange('>=1.0')).toMatch(/inválida/);
    expect(checkAppRange('')).toMatch(/inválida/);
    expect(checkAppRange(42)).toMatch(/inválida/);
  });
});
