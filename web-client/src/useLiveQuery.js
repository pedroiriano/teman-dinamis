import { useEffect, useState } from 'react';

export function useLiveQuery(value, delay = 260) {
  const [query, setQuery] = useState(value.trim());
  useEffect(() => {
    const timer = setTimeout(() => setQuery(value.trim()), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return query;
}
