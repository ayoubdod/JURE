'use client';

import { useCallback, useEffect, useState } from 'react';
import { Landmark } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAppTranslation } from '@/i18n';
import { formatDateTime } from '@/i18n/format';
import {
  apiAcceptCourtProposal,
  apiCourtHistory,
  apiCourtProcedures,
  apiCourtProposals,
  apiCourtSyncLogs,
  apiCreateCourtTracking,
  apiListCourtTracking,
  apiManualCourtEntry,
  apiRejectCourtProposal,
  apiSyncCourtTracking,
  type CourtProcedure,
  type CourtProposal,
  type CourtSnapshot,
  type CourtSyncLog,
  type CourtTracking,
  type SyncResult,
} from '@/services/court-tracking/api';
import { WorkspaceCard } from './ui';

type Copy = ReturnType<typeof useCourtCopy>;

function useCourtCopy() {
  const { t, lang } = useAppTranslation();
  return { copy: t.cases.workspaces.litigation.detail.courtTracking, lang };
}

const EVENT_TYPES = [
  'REGISTRATION',
  'HEARING',
  'POSTPONEMENT',
  'PROCEDURAL_ACTION',
  'DECISION',
  'JUDGMENT',
  'OTHER',
] as const;

type DraftEvent = {
  event_type: string;
  description: string;
  event_date: string;
  hearing_date: string;
};

const emptyEvent = (): DraftEvent => ({
  event_type: 'HEARING',
  description: '',
  event_date: '',
  hearing_date: '',
});

function errorText(error: unknown, fallback: string): string {
  const data = (error as { response?: { data?: { detail?: string; message?: string } } })?.response?.data;
  return data?.detail || data?.message || fallback;
}

function statusNote(copy: Copy['copy'], result: string): string {
  if (result === 'SUCCESS') return copy.successNote;
  if (result === 'FAILED') return copy.failedNote;
  if (result === 'NOT_CONFIGURED') return copy.notConfiguredNote;
  return copy.manualRequiredNote;
}

export default function CourtTrackingPanel({
  caseItem,
  canEdit,
  onCaseChange,
}: {
  caseItem: API.Case;
  canEdit: boolean;
  onCaseChange: (next: API.Case) => void;
}) {
  const { copy, lang } = useCourtCopy();
  const [tracking, setTracking] = useState<CourtTracking | null>(null);
  const [procedures, setProcedures] = useState<CourtProcedure[]>([]);
  const [proposals, setProposals] = useState<CourtProposal[]>([]);
  const [logs, setLogs] = useState<CourtSyncLog[]>([]);
  const [history, setHistory] = useState<CourtSnapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [caseNumber, setCaseNumber] = useState('');
  const [courtName, setCourtName] = useState('');
  const [jurisdiction, setJurisdiction] = useState('');
  const [city, setCity] = useState('');
  const [nextHearing, setNextHearing] = useState('');
  const [judge, setJudge] = useState('');
  const [events, setEvents] = useState<DraftEvent[]>([emptyEvent()]);

  const when = (value: string | null | undefined) =>
    value ? formatDateTime(value, lang) : copy.never;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await apiListCourtTracking(caseItem.id);
      const row = list.data.results[0] ?? null;
      setTracking(row);
      if (!row) {
        setProcedures([]);
        setProposals([]);
        setLogs([]);
        setHistory([]);
        return;
      }
      const [procs, props, syncs, snaps] = await Promise.all([
        apiCourtProcedures(row.id),
        apiCourtProposals(row.id),
        apiCourtSyncLogs(row.id),
        apiCourtHistory(row.id),
      ]);
      setProcedures(procs.data.results);
      setProposals(props.data.results);
      setLogs(syncs.data.results);
      setHistory(snaps.data.results);
    } catch (err) {
      setError(errorText(err, copy.loadError));
    } finally {
      setLoading(false);
    }
  }, [caseItem.id, copy.loadError]);

  useEffect(() => {
    void load();
  }, [load]);

  const connect = async () => {
    setBusy(true);
    setError('');
    try {
      await apiCreateCourtTracking({
        case: caseItem.id,
        external_case_number: caseNumber.trim(),
        court_name: courtName.trim(),
        jurisdiction: jurisdiction.trim(),
        city: city.trim(),
      });
      setCaseNumber('');
      await load();
    } catch (err) {
      setError(errorText(err, copy.loadError));
    } finally {
      setBusy(false);
    }
  };

  const synchronize = async () => {
    if (!tracking) return;
    setBusy(true);
    setError('');
    try {
      const response = await apiSyncCourtTracking(tracking.id);
      setNotice(response.data.message || statusNote(copy, response.data.result));
      await load();
    } catch (err) {
      setError(errorText(err, copy.loadError));
    } finally {
      setBusy(false);
    }
  };

  const record = async () => {
    if (!tracking) return;
    setBusy(true);
    setError('');
    try {
      const proceduresPayload = events
        .filter((event) => event.description.trim())
        .map((event) => ({
          event_type: event.event_type,
          description: event.description.trim(),
          event_date: event.event_date || null,
          hearing_date: event.hearing_date || null,
        }));
      const response = await apiManualCourtEntry(tracking.id, {
        source_reference: 'mahakim.ma/suivi/dossier-suivi',
        next_hearing_date: nextHearing || null,
        judge_name: judge.trim(),
        procedures: proceduresPayload,
      });
      setNotice(response.data.message || copy.successNote);
      setEvents([emptyEvent()]);
      setNextHearing('');
      setJudge('');
      await load();
    } catch (err) {
      setError(errorText(err, copy.loadError));
    } finally {
      setBusy(false);
    }
  };

  const decide = async (proposal: CourtProposal, accept: boolean) => {
    if (!tracking) return;
    setBusy(true);
    setError('');
    try {
      if (accept) {
        const response = await apiAcceptCourtProposal(tracking.id, proposal.id);
        if (response.data.case_specific_data) {
          onCaseChange({
            ...caseItem,
            case_specific_data: response.data.case_specific_data,
            status: (response.data.status as API.Case['status']) || caseItem.status,
          });
        }
      } else {
        await apiRejectCourtProposal(tracking.id, proposal.id);
      }
      await load();
    } catch (err) {
      const data = (err as { response?: { data?: { detail?: string } } })?.response?.data;
      setError(data?.detail || copy.loadError);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const resultLabel = (result: SyncResult | string) =>
    copy.statuses[result as keyof typeof copy.statuses] || result;

  const fieldLabel = (key: string) =>
    copy.fields[key as keyof typeof copy.fields] || key;

  const eventLabel = (key: string) =>
    copy.eventTypes[key as keyof typeof copy.eventTypes] || key;

  if (loading) {
    return <p className="text-sm text-slate-500">{copy.status}…</p>;
  }

  return (
    <div className="space-y-4 text-start">
      {error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="rounded-lg border border-[#64499D]/20 bg-[#F7F4FF] px-3 py-2 text-sm text-[#4D3680] dark:bg-[#64499D]/15 dark:text-violet-100">
          {notice}
        </p>
      ) : null}

      {!tracking ? (
        <WorkspaceCard title={copy.connect}>
          <p className="mb-3 text-sm text-slate-600 dark:text-zinc-300">{copy.connectHint}</p>
          {canEdit ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm">
                <span>{copy.caseNumber}</span>
                <Input value={caseNumber} onChange={(event) => setCaseNumber(event.target.value)} />
              </label>
              <label className="space-y-1 text-sm">
                <span>{copy.court}</span>
                <Input value={courtName} onChange={(event) => setCourtName(event.target.value)} />
              </label>
              <label className="space-y-1 text-sm">
                <span>{copy.jurisdiction}</span>
                <Input value={jurisdiction} onChange={(event) => setJurisdiction(event.target.value)} />
              </label>
              <label className="space-y-1 text-sm">
                <span>{copy.city}</span>
                <Input value={city} onChange={(event) => setCity(event.target.value)} />
              </label>
              <div className="sm:col-span-2">
                <Button
                  type="button"
                  disabled={busy || !caseNumber.trim()}
                  className="bg-[#64499D] text-white hover:bg-[#4D3680]"
                  onClick={() => void connect()}
                >
                  <Landmark className="me-2 h-4 w-4" />
                  {copy.saveConnection}
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500">{copy.notConfiguredNote}</p>
          )}
        </WorkspaceCard>
      ) : (
        <>
          <WorkspaceCard
            title={copy.provider}
            action={
              canEdit ? (
                <Button type="button" variant="outline" disabled={busy} onClick={() => void synchronize()}>
                  {copy.refresh}
                </Button>
              ) : null
            }
          >
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">{copy.provider}</dt>
                <dd className="font-medium">Mahakim</dd>
              </div>
              <div>
                <dt className="text-slate-500">{copy.status}</dt>
                <dd className="font-medium">{resultLabel(tracking.tracking_status)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{copy.court}</dt>
                <dd className="font-medium">{tracking.court_name || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{copy.caseNumber}</dt>
                <dd className="font-medium">{tracking.external_case_number}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{copy.lastSuccess}</dt>
                <dd className="font-medium">{when(tracking.last_successful_sync_at)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{copy.nextSync}</dt>
                <dd className="font-medium">{tracking.next_sync_at ? when(tracking.next_sync_at) : copy.notScheduled}</dd>
              </div>
            </dl>
            <p className="mt-3 text-sm text-slate-600 dark:text-zinc-300">{copy.manualRequiredNote}</p>
            {tracking.last_error ? (
              <p className="mt-2 text-sm text-amber-700 dark:text-amber-200">{tracking.last_error}</p>
            ) : null}
          </WorkspaceCard>

          {canEdit ? (
            <WorkspaceCard title={copy.manualTitle}>
              <p className="mb-3 text-sm text-slate-600 dark:text-zinc-300">{copy.manualHint}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-sm">
                  <span>{copy.nextHearing}</span>
                  <Input type="date" value={nextHearing} onChange={(event) => setNextHearing(event.target.value)} />
                </label>
                <label className="space-y-1 text-sm">
                  <span>{copy.judge}</span>
                  <Input value={judge} onChange={(event) => setJudge(event.target.value)} />
                </label>
              </div>
              <div className="mt-4 space-y-3">
                {events.map((event, index) => (
                  <div key={index} className="grid gap-2 rounded-lg border border-slate-200 p-3 dark:border-zinc-800 sm:grid-cols-2">
                    <label className="space-y-1 text-sm">
                      <span>{copy.eventType}</span>
                      <select
                        className="h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                        value={event.event_type}
                        onChange={(change) =>
                          setEvents((rows) =>
                            rows.map((row, rowIndex) =>
                              rowIndex === index ? { ...row, event_type: change.target.value } : row
                            )
                          )
                        }
                      >
                        {EVENT_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {eventLabel(type)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1 text-sm">
                      <span>{copy.eventDate}</span>
                      <Input
                        type="date"
                        value={event.event_date}
                        onChange={(change) =>
                          setEvents((rows) =>
                            rows.map((row, rowIndex) =>
                              rowIndex === index ? { ...row, event_date: change.target.value } : row
                            )
                          )
                        }
                      />
                    </label>
                    <label className="space-y-1 text-sm sm:col-span-2">
                      <span>{copy.eventDescription}</span>
                      <Textarea
                        value={event.description}
                        onChange={(change) =>
                          setEvents((rows) =>
                            rows.map((row, rowIndex) =>
                              rowIndex === index ? { ...row, description: change.target.value } : row
                            )
                          )
                        }
                      />
                    </label>
                    <label className="space-y-1 text-sm">
                      <span>{copy.hearingDate}</span>
                      <Input
                        type="date"
                        value={event.hearing_date}
                        onChange={(change) =>
                          setEvents((rows) =>
                            rows.map((row, rowIndex) =>
                              rowIndex === index ? { ...row, hearing_date: change.target.value } : row
                            )
                          )
                        }
                      />
                    </label>
                    {events.length > 1 ? (
                      <div className="flex items-end">
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => setEvents((rows) => rows.filter((_, rowIndex) => rowIndex !== index))}
                        >
                          {copy.removeEvent}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
                <Button type="button" variant="outline" onClick={() => setEvents((rows) => [...rows, emptyEvent()])}>
                  {copy.addEvent}
                </Button>
              </div>
              <Button
                type="button"
                className="mt-3 bg-[#64499D] text-white hover:bg-[#4D3680]"
                disabled={busy}
                onClick={() => void record()}
              >
                {copy.record}
              </Button>
            </WorkspaceCard>
          ) : null}

          <WorkspaceCard title={copy.pending}>
            {proposals.filter((row) => row.status === 'PENDING' || row.status === 'CONFLICT').length === 0 ? (
              <p className="text-sm text-slate-500">{copy.noProposals}</p>
            ) : (
              <ul className="space-y-3">
                {proposals
                  .filter((row) => row.status === 'PENDING' || row.status === 'CONFLICT')
                  .map((proposal) => (
                    <li key={proposal.id} className="rounded-lg border border-slate-200 p-3 text-sm dark:border-zinc-800">
                      <p className="font-medium">{fieldLabel(proposal.field_key)}</p>
                      <p className="text-slate-600 dark:text-zinc-300">
                        {proposal.current_value || '—'} → {proposal.proposed_value}
                      </p>
                      <p className="mt-1 text-slate-500">
                        {proposal.status === 'CONFLICT'
                          ? copy.conflictHint
                          : proposal.apply_policy === 'COMPARE_ONLY'
                            ? copy.compareOnly
                            : copy.proposeUpdate}
                      </p>
                      {canEdit && (proposal.status === 'PENDING' || proposal.status === 'CONFLICT') ? (
                        <div className="mt-2 flex gap-2">
                          {proposal.status === 'PENDING' && proposal.apply_policy === 'PROPOSE_UPDATE' ? (
                            <Button type="button" size="sm" disabled={busy} onClick={() => void decide(proposal, true)}>
                              {copy.accept}
                            </Button>
                          ) : null}
                          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void decide(proposal, false)}>
                            {copy.reject}
                          </Button>
                        </div>
                      ) : null}
                    </li>
                  ))}
              </ul>
            )}
          </WorkspaceCard>

          <WorkspaceCard title={copy.timeline}>
            {procedures.filter((row) => row.is_current).length === 0 ? (
              <p className="text-sm text-slate-500">{copy.noEvents}</p>
            ) : (
              <ol className="space-y-3">
                {procedures
                  .filter((row) => row.is_current)
                  .map((procedure) => (
                    <li key={procedure.id} className="border-s-2 border-[#64499D] ps-3">
                      <p className="text-sm font-medium">
                        {eventLabel(procedure.event_type)}
                        {procedure.event_date ? ` · ${procedure.event_date}` : ''}
                      </p>
                      <p className="text-sm text-slate-600 dark:text-zinc-300">{procedure.description}</p>
                      <p className="text-xs text-slate-500">
                        {procedure.source_reference || copy.sourceManual}
                        {procedure.is_current ? '' : ` · ${copy.superseded}`}
                      </p>
                    </li>
                  ))}
              </ol>
            )}
          </WorkspaceCard>

          <WorkspaceCard title={copy.history}>
            {logs.length === 0 && history.length === 0 ? (
              <p className="text-sm text-slate-500">{copy.noLogs}</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {history.map((snapshot) => (
                  <li key={`snap-${snapshot.id}`} className="rounded-lg border border-slate-200 px-3 py-2 dark:border-zinc-800">
                    <p className="font-medium">
                      {snapshot.source_kind === 'EXTERNAL_RETRIEVAL' ? copy.sourceExternal : copy.sourceManual}
                    </p>
                    <p className="text-slate-500">
                      {copy.verifiedAt}: {when(snapshot.verified_at || snapshot.retrieved_at)}
                      {snapshot.verified_by
                        ? ` · ${snapshot.verified_by.first_name} ${snapshot.verified_by.last_name}`
                        : ''}
                    </p>
                  </li>
                ))}
                {logs.map((log) => (
                  <li key={`log-${log.id}`} className="rounded-lg border border-slate-200 px-3 py-2 dark:border-zinc-800">
                    <p className="font-medium">
                      {resultLabel(log.result)} · {when(log.started_at)}
                    </p>
                    <p className="text-slate-600 dark:text-zinc-300">{log.diagnostic}</p>
                    <p className="text-xs text-slate-500">{statusNote(copy, log.result)}</p>
                  </li>
                ))}
              </ul>
            )}
          </WorkspaceCard>
        </>
      )}
    </div>
  );
}
