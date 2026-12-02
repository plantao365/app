import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import { describe } from '../schedule-admin/types';
import { FilterBar, normalizeSearch } from '../ui/FilterBar';
import { PageHeader } from '../ui/PageHeader';
import { Pagination, usePagination } from '../ui/Pagination';
import { parameterPath } from './paths';
import { fetchParameterValues, PARAMETER_DEFS, type ParameterValues } from './types';

/** Parâmetros da equipe: um registro por linha; a edição abre em rota própria. */
export function ParametersList() {
  const [params, setParams] = useState<ParameterValues | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetchParameterValues((url, signal) => api.get(url, signal), controller.signal)
      .then(setParams)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(describe(err, 'Não foi possível carregar os parâmetros.'));
        }
      });
    return () => controller.abort();
  }, []);

  const visible = useMemo(() => {
    const term = normalizeSearch(search);
    return PARAMETER_DEFS.filter(
      (d) => !term || normalizeSearch(`${d.name} ${d.description}`).includes(term),
    );
  }, [search]);

  const pager = usePagination(visible, search);

  return (
    <section className="sad-block">
      <PageHeader
        title="Parâmetros"
        description="Regras da equipe aplicadas às próximas escalas geradas. Escalas já geradas não mudam."
      />
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {params === null && !error && (
        <p className="status" role="status">
          Carregando…
        </p>
      )}
      {params && (
        <>
          <FilterBar
            search={search}
            onSearch={setSearch}
            placeholder="Buscar parâmetro"
            onClear={() => setSearch('')}
            clearable={Boolean(search)}
          />
          {visible.length === 0 && (
            <p className="muted">Nenhum registro encontrado para os filtros aplicados.</p>
          )}
          {visible.length > 0 && (
            <div className="ui-table-wrap">
              <table className="ui-table" aria-label="Parâmetros">
                <thead>
                  <tr>
                    <th scope="col">Parâmetro</th>
                    <th scope="col">Descrição</th>
                    <th scope="col">Valor</th>
                    <th scope="col">
                      <span className="sr-only">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pager.slice.map((d) => (
                    <tr key={d.key}>
                      <th scope="row">{d.name}</th>
                      <td>{d.description}</td>
                      <td>{d.valueLabel(params)}</td>
                      <td className="ui-col-actions">
                        <Link
                          to={parameterPath(d.key)}
                          className="btn sm"
                          aria-label={`Editar ${d.name}`}
                        >
                          Editar
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pagination
            noun={['parâmetro', 'parâmetros']}
            total={PARAMETER_DEFS.length}
            filtered={visible.length}
            page={pager.page}
            pages={pager.pages}
            pageSize={pager.pageSize}
            onPage={pager.setPage}
            onPageSize={pager.setPageSize}
          />
        </>
      )}
    </section>
  );
}
