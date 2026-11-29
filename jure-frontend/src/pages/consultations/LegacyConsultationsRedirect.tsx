import { Navigate, useParams, useSearchParams } from 'react-router';
import { useEffect, useState } from 'react';
import CaseWorkspaceSkeleton from '@/components/case/workspace/shell/CaseWorkspaceSkeleton';
import { caseWorkspacePath } from '@/lib/caseRoutes';
import { apiGetConsultation } from '@/services/consultations/api';

/** Legacy inbox list → unified consultations with received stage. */
export function LegacyConsultationsListRedirect() {
  return <Navigate to="/dashboard/cases/consultations?stage=received" replace />;
}

/**
 * Legacy inbox detail → request shell, or the linked consultation case when one exists.
 */
export function LegacyConsultationDetailRedirect() {
  const { id = '' } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const [target, setTarget] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!id) {
      setFailed(true);
      return;
    }
    apiGetConsultation(id)
      .then((res) => {
        if (cancelled) return;
        const data = res.data;
        if (data.consultationCaseId) {
          setTarget(
            caseWorkspacePath({
              id: data.consultationCaseId,
              title: data.subject,
              reference: data.consultationCaseReference || data.reference,
              caseType: 'CONSULTATION',
            }),
          );
          return;
        }
        const qs = searchParams.toString();
        setTarget(
          `/dashboard/cases/consultations/requests/${data.id}${qs ? `?${qs}` : ''}`,
        );
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [id, searchParams]);

  if (failed) {
    return <Navigate to="/dashboard/cases/consultations?stage=received" replace />;
  }
  if (!target) return <CaseWorkspaceSkeleton />;
  return <Navigate to={target} replace />;
}
