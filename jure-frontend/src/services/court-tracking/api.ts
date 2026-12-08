import axiosInstance from '@/utils/axiosInstance';

const BASE = '/court-tracking/';

export type CourtTrackingStatus = 'MANUAL_REQUIRED' | 'NOT_CONFIGURED' | 'DISABLED';
export type SyncResult = 'SUCCESS' | 'FAILED' | 'MANUAL_REQUIRED' | 'NOT_CONFIGURED';

export type CourtTracking = {
  id: number;
  case: number;
  provider: string;
  external_case_number: string;
  court_reference: string;
  court_name: string;
  jurisdiction: string;
  city: string;
  is_enabled: boolean;
  tracking_status: CourtTrackingStatus;
  last_synced_at: string | null;
  last_successful_sync_at: string | null;
  next_sync_at: string | null;
  last_error: string;
  created_at: string;
  updated_at: string;
};

export type CourtProcedure = {
  id: number;
  external_event_id: string;
  event_type: string;
  description: string;
  event_date: string | null;
  hearing_date: string | null;
  source_reference: string;
  first_detected_at: string;
  verification_status: string;
  is_current: boolean;
  snapshot: number;
  previous: number | null;
};

export type CourtProposal = {
  id: number;
  field_key: string;
  current_value: string;
  proposed_value: string;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'CONFLICT' | string;
  apply_policy: 'PROPOSE_UPDATE' | 'COMPARE_ONLY' | string;
  reason: string;
  created: string;
};

export type CourtSyncLog = {
  id: number;
  started_at: string;
  completed_at: string | null;
  result: SyncResult;
  error_category: string;
  records_retrieved: number;
  changes_detected: number;
  diagnostic: string;
  mode: string;
  confirms_no_developments: boolean;
};

export type CourtSnapshot = {
  id: number;
  retrieved_at: string;
  source_reference: string;
  retrieval_status: string;
  source_kind: 'MANUAL_VERIFICATION' | 'EXTERNAL_RETRIEVAL' | string;
  verified_at: string | null;
  verified_by: { id: number; first_name: string; last_name: string } | null;
  comparison: {
    new?: string[];
    modified?: unknown[];
    unchanged?: string[];
    absent?: string[];
  };
};

export type SyncResponse = {
  result: SyncResult;
  message: string;
  error_category: string;
  changes_detected: number;
  records_retrieved: number;
  snapshot_id: number | null;
  confirms_no_developments: boolean;
  tracking?: CourtTracking;
  source_kind?: string;
  verified_at?: string | null;
  case_specific_data?: Record<string, unknown>;
  status?: string;
  detail?: string;
  code?: string;
};

type Page<T> = { count: number; results: T[] };

export const apiListCourtTracking = (caseId: number) =>
  axiosInstance.get<Page<CourtTracking>>(BASE, { params: { case: caseId } });

export const apiCreateCourtTracking = (body: {
  case: number;
  external_case_number: string;
  court_name?: string;
  court_reference?: string;
  jurisdiction?: string;
  city?: string;
}) => axiosInstance.post<CourtTracking>(BASE, body);

export const apiSyncCourtTracking = (id: number) =>
  axiosInstance.post<SyncResponse>(`${BASE}${id}/sync/`);

export const apiManualCourtEntry = (
  id: number,
  body: {
    source_reference?: string;
    external_case_number?: string;
    court_name?: string;
    judge_name?: string;
    next_hearing_date?: string | null;
    procedures?: {
      event_type: string;
      description: string;
      event_date?: string | null;
      hearing_date?: string | null;
      external_event_id?: string;
    }[];
  }
) => axiosInstance.post<SyncResponse>(`${BASE}${id}/manual-entry/`, body);

export const apiCourtProcedures = (id: number) =>
  axiosInstance.get<Page<CourtProcedure>>(`${BASE}${id}/procedures/`);

export const apiCourtProposals = (id: number) =>
  axiosInstance.get<Page<CourtProposal>>(`${BASE}${id}/proposals/`);

export const apiCourtSyncLogs = (id: number) =>
  axiosInstance.get<Page<CourtSyncLog>>(`${BASE}${id}/sync-logs/`);

export const apiCourtHistory = (id: number) =>
  axiosInstance.get<Page<CourtSnapshot>>(`${BASE}${id}/history/`);

export const apiAcceptCourtProposal = (trackingId: number, proposalId: number) =>
  axiosInstance.post<SyncResponse>(`${BASE}${trackingId}/proposals/${proposalId}/accept/`);

export const apiRejectCourtProposal = (trackingId: number, proposalId: number) =>
  axiosInstance.post(`${BASE}${trackingId}/proposals/${proposalId}/reject/`);
