/**
 * Faixa de versões do app (`plantao365` no manifesto): comparadores separados por espaço, todos
 * valendo ao mesmo tempo. Aceita `>=`, `>`, `<=`, `<`, `=` e `^` (ex.: `>=1.33.0 <2.0.0`, `^1.33.0`).
 * O sufixo de pré-lançamento (`-rc.1`) é ignorado na comparação: `1.33.0-rc.2` vale como `1.33.0`.
 */
type Triple = [number, number, number];

const TOKEN = /^(>=|<=|>|<|=|\^)?(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/;

const compare = (a: Triple, b: Triple) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/** `X.Y.Z` ou `X.Y.Z-pre` para [X, Y, Z]; `null` se não for versão. */
export function parseAppVersion(version: string): Triple | null {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/.exec(version.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

type Bound = { op: '>=' | '>' | '<=' | '<' | '='; v: Triple };

function parseRange(range: string): Bound[] | null {
  const tokens = range.trim().split(/\s+/);
  if (tokens.length === 0 || tokens.length > 4 || tokens[0] === '') return null;
  const bounds: Bound[] = [];
  for (const token of tokens) {
    const m = TOKEN.exec(token);
    if (!m) return null;
    const v: Triple = [Number(m[2]), Number(m[3]), Number(m[4])];
    const op = m[1] ?? '=';
    if (op === '^') {
      bounds.push({ op: '>=', v });
      bounds.push({ op: '<', v: v[0] > 0 ? [v[0] + 1, 0, 0] : [0, v[1] + 1, 0] });
    } else {
      bounds.push({ op: op as Bound['op'], v });
    }
  }
  return bounds;
}

/** Mensagem de erro de uma faixa mal formada; `null` = válida. */
export function checkAppRange(range: unknown): string | null {
  if (typeof range !== 'string' || !parseRange(range)) {
    return 'faixa inválida; use comparadores como ">=1.33.0 <2.0.0" ou "^1.33.0".';
  }
  return null;
}

/** A versão do app satisfaz a faixa? Faixa ou versão inválida = `false`. */
export function satisfiesAppRange(range: string, version: string): boolean {
  const bounds = parseRange(range);
  const v = parseAppVersion(version);
  if (!bounds || !v) return false;
  return bounds.every(({ op, v: limit }) => {
    const c = compare(v, limit);
    return op === '>='
      ? c >= 0
      : op === '>'
        ? c > 0
        : op === '<='
          ? c <= 0
          : op === '<'
            ? c < 0
            : c === 0;
  });
}
