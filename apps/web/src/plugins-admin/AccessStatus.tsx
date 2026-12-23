import './plugins-admin.css';

/** Ícone de autorizado (✓) ou negado (✕); o texto ao lado fica por conta do AccessStatusText. */
export function AccessStatusIcon({ granted }: { granted: boolean }) {
  return (
    <span className={granted ? 'plugins-access-ok' : 'plugins-access-denied'} aria-hidden="true">
      {granted ? '✓' : '✕'}
    </span>
  );
}

/** Autorizado só para leitor de tela (o ícone basta); negado também aparece escrito. */
export function AccessStatusText({ granted }: { granted: boolean }) {
  return granted ? (
    <span className="sr-only"> · Autorizado</span>
  ) : (
    <span className="plugins-access-denied"> · Não autorizado</span>
  );
}
