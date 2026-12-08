import { formatDate } from '@plantao365/web-sdk';
const NUMBER = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

const MONTHS_SHORT = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];

export function formatHours(hours: number): string {
  return `${NUMBER.format(hours)}h`;
}

export function formatSignedHours(hours: number): string {
  if (hours === 0) return '0h';
  return `${hours > 0 ? '+' : '-'}${NUMBER.format(Math.abs(hours))}h`;
}

export function diffClass(hours: number): string {
  if (hours > 0) return 'bal-pos';
  if (hours < 0) return 'bal-neg';
  return '';
}

export function formatMonth(month: string): string {
  const name = MONTHS_SHORT[Number(month.slice(5, 7)) - 1] ?? month;
  return `${name}/${month.slice(0, 4)}`;
}

export { formatDate };

export function parseHours(raw: string): number | null {
  const text = raw.trim().replace(',', '.');
  if (!/^[+-]?\d+(\.\d+)?$/.test(text)) return null;
  return Number(text);
}
