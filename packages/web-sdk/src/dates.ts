/*
 * Formatação de datas do Plantão365: sempre dd/MM/yyyy (e HH:mm[:ss] com hora), no fuso do sistema.
 * App e plugins devem usar estas funções em vez de `toLocale*String`/`Intl.DateTimeFormat`, para que
 * toda data exibida tenha a mesma máscara, independente do idioma do navegador.
 */

const TIME_ZONE = 'America/Sao_Paulo';
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

const parts = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function zoned(value: string | Date): Record<string, string> | null {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const out: Record<string, string> = {};
  for (const p of parts.formatToParts(date)) out[p.type] = p.value;
  return out;
}

/**
 * `dd/MM/yyyy`. Aceita data local (`2026-12-08`, sem conversão de fuso) ou instante ISO
 * (`2026-12-08T20:45:20Z`, convertido para o fuso do sistema). Valor vazio ou inválido volta como veio.
 */
export function formatDate(value: string | Date | null | undefined): string {
  if (value == null || value === '') return '';
  if (typeof value === 'string') {
    const m = DATE_ONLY.exec(value);
    if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  }
  const z = zoned(value);
  return z ? `${z.day}/${z.month}/${z.year}` : String(value);
}

/** `dd/MM/yyyy HH:mm` (ou `HH:mm:ss` com `seconds`), no fuso do sistema. */
export function formatDateTime(
  value: string | Date | null | undefined,
  options: { seconds?: boolean } = {},
): string {
  if (value == null || value === '') return '';
  const z = zoned(value);
  if (!z) return String(value);
  const time = `${z.hour}:${z.minute}${options.seconds ? `:${z.second}` : ''}`;
  return `${z.day}/${z.month}/${z.year} ${time}`;
}

/** `dd/MM/yyyy a dd/MM/yyyy`; início e fim iguais mostram uma data só. */
export function formatDateRange(start: string, end: string): string {
  return start === end ? formatDate(start) : `${formatDate(start)} a ${formatDate(end)}`;
}
