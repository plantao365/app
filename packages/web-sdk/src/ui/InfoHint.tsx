import { useState, type ReactNode } from 'react';
import { InfoDialog } from './InfoDialog.js';

/**
 * Botão "ⓘ" que abre um `InfoDialog` com a orientação do campo ou da seção.
 * Para texto longo e de consulta; aviso que muda a decisão fica visível na tela.
 */
export function InfoHint({
  label,
  title,
  children,
}: {
  /** Nome acessível do botão, ex.: "Sobre API ID". */
  label: string;
  /** Título do diálogo; padrão: o próprio `label`. */
  title?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="ui-info-hint"
        aria-label={label}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5M12 8h.01" />
        </svg>
      </button>
      {open && (
        <InfoDialog title={title ?? label} onClose={() => setOpen(false)}>
          {children}
        </InfoDialog>
      )}
    </>
  );
}
