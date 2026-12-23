import { useId, useState, type ReactNode } from 'react';

/** Botão "?" ao lado de um acesso: os detalhes só aparecem depois do clique. */
export function AccessHint({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button
        type="button"
        className="plugins-hint"
        aria-label={`Sobre ${label}`}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        ?
      </button>
      {open && (
        <span id={id} className="plugins-hint-panel muted block">
          {children}
        </span>
      )}
    </>
  );
}
