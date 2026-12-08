import { describe, expect, it } from 'vitest';
import { formatDate, formatDateRange, formatDateTime } from './dates.js';

describe('datas dd/MM/yyyy', () => {
  it('data local sem conversão de fuso', () => {
    expect(formatDate('2026-12-08')).toBe('08/12/2026');
  });

  it('instante ISO convertido para o fuso do sistema', () => {
    expect(formatDate('2026-12-09T01:30:00Z')).toBe('08/12/2026');
    expect(formatDateTime('2026-12-08T20:45:20Z')).toBe('08/12/2026 17:45');
    expect(formatDateTime('2026-12-08T20:45:20Z', { seconds: true })).toBe('08/12/2026 17:45:20');
  });

  it('vazio e inválido', () => {
    expect(formatDate(null)).toBe('');
    expect(formatDateTime('')).toBe('');
    expect(formatDate('lixo')).toBe('lixo');
  });

  it('período', () => {
    expect(formatDateRange('2026-12-08', '2027-01-07')).toBe('08/12/2026 a 07/01/2027');
    expect(formatDateRange('2026-12-08', '2026-12-08')).toBe('08/12/2026');
  });
});
