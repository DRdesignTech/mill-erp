import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';

/** Syncs table search, sort, page, and custom filter keys in the URL query string */
export function useTableFilters(defaults = {}) {
  const [searchParams, setSearchParams] = useSearchParams();

  const filters = useMemo(() => {
    const obj = {
      q: searchParams.get('q') || '',
      sortBy: searchParams.get('sortBy') || defaults.sortBy || '',
      sortDir: searchParams.get('sortDir') || defaults.sortDir || 'desc',
      page: Math.max(1, Number(searchParams.get('page')) || 1),
      pageSize: Number(searchParams.get('pageSize')) || defaults.pageSize || 12,
    };
    Object.keys(defaults).forEach((k) => {
      if (!(k in obj)) {
        obj[k] = searchParams.get(k) ?? defaults[k];
      }
    });
    // Also read any extra params currently present
    searchParams.forEach((val, key) => {
      if (!(key in obj)) obj[key] = val;
    });
    return obj;
  }, [searchParams, defaults]);

  const setFilter = useCallback(
    (key, value) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value === '' || value === null || value === undefined || value === 'ALL') {
            next.delete(key);
          } else {
            next.set(key, String(value));
          }
          if (key !== 'page') next.set('page', '1');
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  const setSort = useCallback(
    (colKey) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          const curBy = next.get('sortBy') || defaults.sortBy;
          const curDir = next.get('sortDir') || defaults.sortDir || 'desc';
          if (curBy === colKey) {
            next.set('sortDir', curDir === 'asc' ? 'desc' : 'asc');
          } else {
            next.set('sortBy', colKey);
            next.set('sortDir', 'asc');
          }
          next.set('page', '1');
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams, defaults.sortBy, defaults.sortDir]
  );

  const resetFilters = useCallback(() => {
    setSearchParams({}, { replace: true });
  }, [setSearchParams]);

  return { filters, setFilter, setSort, resetFilters };
}
