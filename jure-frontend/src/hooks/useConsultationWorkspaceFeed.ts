import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDebounce } from '@/hooks/use-debounce';
import {
  apiListConsultationWorkspace,
  type ConsultationWorkspaceItem,
  type ConsultationWorkspaceParams,
  type ConsultationWorkspaceStage,
  type ConsultationWorkspaceStageCounts,
} from '@/services/consultations/api';

const EMPTY_COUNTS: ConsultationWorkspaceStageCounts = {
  received: 0,
  to_process: 0,
  to_confirm: 0,
  scheduled: 0,
  completed: 0,
  cancelled: 0,
};

export function useConsultationWorkspaceFeed(options: {
  stage: ConsultationWorkspaceStage | 'all';
  search: string;
  page: number;
  pageSize: number;
  refreshKey?: number;
  enabled?: boolean;
}) {
  const { stage, search, page, pageSize, refreshKey = 0, enabled = true } = options;
  const [rows, setRows] = useState<ConsultationWorkspaceItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [stageCounts, setStageCounts] = useState<ConsultationWorkspaceStageCounts>(EMPTY_COUNTS);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const debouncedSearch = useDebounce(search, 300);
  const params = useMemo<ConsultationWorkspaceParams>(
    () => ({
      stage,
      search: debouncedSearch.trim() || undefined,
      page,
      page_size: pageSize,
    }),
    [stage, debouncedSearch, page, pageSize],
  );

  const fetchList = useCallback(() => {
    if (!enabled) return;
    setIsLoading(true);
    setLoadError(false);
    apiListConsultationWorkspace(params)
      .then((res) => {
        setRows(res.data?.results ?? []);
        setTotalCount(res.data?.count ?? 0);
        setStageCounts(res.data?.stageCounts ?? EMPTY_COUNTS);
      })
      .catch(() => {
        setLoadError(true);
        setRows([]);
        setTotalCount(0);
        setStageCounts(EMPTY_COUNTS);
      })
      .finally(() => setIsLoading(false));
  }, [enabled, params]);

  useEffect(() => {
    fetchList();
  }, [fetchList, refreshKey]);

  return {
    rows,
    totalCount,
    stageCounts,
    isLoading,
    loadError,
    refetch: fetchList,
  };
}
