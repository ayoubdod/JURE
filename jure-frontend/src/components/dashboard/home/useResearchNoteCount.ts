import { useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import { apiGetResearchNotes, unwrapResearchNoteCount } from '@/services/research-notes/api';

export function useResearchNoteCount(): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    apiGetResearchNotes({ page_size: 1 })
      .then((res) => {
        if (!cancelled) setCount(unwrapResearchNoteCount(res.data));
      })
      .catch((err) => {
        if (!cancelled && isAxiosError(err)) setCount(0);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return count;
}
