import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from './format';

export function useRecords<T>(fetchRecords: () => Promise<T[]>) {
  const [records, setRecords] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  const reload = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const next = await fetchRecords();
      if (id === requestId.current) setRecords(next);
    } catch (err) {
      if (id === requestId.current) setError(errorMessage(err, 'Could not load this list. Try again.'));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [fetchRecords]);

  useEffect(() => {
    void reload();
    return () => { requestId.current += 1; };
  }, [reload]);

  return { records, error, loading, reload };
}
