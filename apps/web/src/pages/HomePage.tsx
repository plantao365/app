import { BrandMark } from '../layout/icons';
import { Slot } from '../plugins/Slot';

/** Tela inicial: só a marca do app; plugins acrescentam conteúdo pelo slot `home`. */
export function HomePage() {
  return (
    <section className="home">
      <h1 className="sr-only">Início</h1>
      <span className="home-mark">
        <BrandMark />
      </span>
      <Slot name="home" />
    </section>
  );
}
