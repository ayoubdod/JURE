import { useId, useState } from 'react';
import { isAxiosError } from 'axios';
import { ChevronDown, Info, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { JuriaMarkdown } from '@/components/juria/JuriaMarkdown';
import {
  apiAskDashboard,
  apiGetDashboardBriefing,
  type DashboardAssistResponse,
} from '@/services/dashboard/api';
import { useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';
import { extractBriefingBullets } from './dashboardHelpers';
import { DashboardCard, RowsSkeleton } from './DashboardCard';
import { FOCUS_RING } from './dashboardStyles';

type Props = {
  enabled: boolean;
};

function AssistResult({ payload }: { payload: DashboardAssistResponse }) {
  const { t, tf } = useAppTranslation();
  const copy = t.dashboard.juriaAssist;
  const h = t.dashboard.home.assistant;
  const [details, setDetails] = useState(false);
  const bullets = extractBriefingBullets(payload.text);
  const sources = payload.sources ?? [];

  return (
    <div className="space-y-2">
      {bullets.length > 0 ? (
        <ul className="list-disc space-y-1 ps-5 text-base leading-relaxed text-foreground">
          {bullets.map((b, i) => (
            <li key={i}>{b}</li>
          ))}
        </ul>
      ) : null}

      {sources.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5" aria-label={copy.sources}>
          {sources.slice(0, 8).map((s, i) => (
            <li
              key={`${s.kind}-${s.id ?? i}`}
              className="max-w-full truncate rounded-full border border-slate-200 px-2 py-0.5 text-caption text-muted-foreground dark:border-slate-700"
              title={details ? s.title : undefined}
            >
              {details ? `[${i + 1}] ${s.title}` : tf(h.sourceKind, { index: i + 1 })}
            </li>
          ))}
        </ul>
      ) : null}

      <button
        type="button"
        onClick={() => setDetails((v) => !v)}
        aria-expanded={details}
        className={cn('inline-flex items-center gap-1 rounded text-caption font-medium text-jure-700 hover:underline dark:text-jure-300', FOCUS_RING)}
      >
        {details ? h.hideDetails : h.details}
        <ChevronDown className={cn('h-3.5 w-3.5 transition-transform motion-reduce:transition-none', details && 'rotate-180')} aria-hidden />
      </button>

      {details ? (
        <div className="space-y-2 rounded-lg bg-slate-50 p-3 dark:bg-white/5">
          <JuriaMarkdown
            content={payload.text || ''}
            className="text-base leading-relaxed text-foreground [&_h3]:text-lg [&_h4]:text-base"
          />
          {payload.caveats?.length ? (
            <div>
              <p className="text-caption font-medium text-muted-foreground">{copy.caveatsTitle}</p>
              <ul className="mt-0.5 list-disc space-y-0.5 ps-4 text-caption text-muted-foreground">
                {payload.caveats.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {payload.retrieval?.description ? (
            <p className="text-caption text-muted-foreground">{payload.retrieval.description}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export default function AssistantPanel({ enabled }: Props) {
  const { t, lang } = useAppTranslation();
  const bodyId = useId();
  const copy = t.dashboard.juriaAssist;
  const h = t.dashboard.home.assistant;
  const [open, setOpen] = useState(false);
  const [briefing, setBriefing] = useState<DashboardAssistResponse | null>(null);
  const [answer, setAnswer] = useState<DashboardAssistResponse | null>(null);
  const [question, setQuestion] = useState('');
  const [loadingBriefing, setLoadingBriefing] = useState(false);
  const [loadingAsk, setLoadingAsk] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!enabled) return null;

  const errMessage = (err: unknown, fallback: string) => {
    if (isAxiosError(err)) {
      const detail = err.response?.data?.detail;
      if (typeof detail === 'string' && detail.trim()) return detail;
      if (err.response?.status === 503) return copy.disabled;
      if (err.response?.status === 402) return copy.creditsExhausted;
    }
    return fallback;
  };

  const loadBriefing = async () => {
    setLoadingBriefing(true);
    setError(null);
    try {
      const res = await apiGetDashboardBriefing(lang);
      setBriefing(res.data);
    } catch (err) {
      setError(errMessage(err, copy.errors.briefing));
    } finally {
      setLoadingBriefing(false);
    }
  };

  const ask = async (q: string) => {
    const trimmed = q.trim();
    if (trimmed.length < 2) return;
    setLoadingAsk(true);
    setError(null);
    try {
      const res = await apiAskDashboard(trimmed, lang);
      setAnswer(res.data);
    } catch (err) {
      setError(errMessage(err, copy.errors.ask));
    } finally {
      setLoadingAsk(false);
    }
  };

  const suggestions = [h.suggestion1, h.suggestion2, h.suggestion3];

  return (
    <div className="relative">
      <div
        aria-hidden
        className="juria-aura-ring pointer-events-none absolute -inset-1 rounded-[1.15rem] opacity-80 blur-md"
      />
      <div
        aria-hidden
        className="juria-aura-orb-a pointer-events-none absolute -end-6 -top-8 h-28 w-28 rounded-full bg-emerald-400/30 blur-2xl dark:bg-emerald-400/20"
      />
      <div
        aria-hidden
        className="juria-aura-orb-b pointer-events-none absolute -bottom-8 -start-4 h-24 w-24 rounded-full bg-violet-500/35 blur-2xl dark:bg-violet-500/25"
      />
      <DashboardCard
        title={
          <span className="inline-flex min-w-0 items-center gap-2">
            <img
              src="/images/juria-icon.png"
              alt=""
              className="h-6 w-6 shrink-0 rounded-md object-contain ring-1 ring-violet-400/30"
            />
            <span className="juria-aura-text truncate">{h.panelTitle}</span>
          </span>
        }
        subtitle={h.panelSubtitle}
        className="juria-aura-card relative overflow-hidden border-emerald-300/50 dark:border-emerald-500/25"
        bodyClassName={open ? undefined : 'pt-0'}
        action={
          <Button
            type="button"
            size="sm"
            variant={open ? 'ghost' : 'default'}
            className={cn(
              'gap-1.5 rounded-full',
              !open && 'juria-aura-btn border-0 text-white shadow-md shadow-violet-500/25 hover:opacity-95',
            )}
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls={bodyId}
          >
            {open ? h.collapse : h.fab}
            <ChevronDown className={cn('h-3.5 w-3.5 transition-transform motion-reduce:transition-none', open && 'rotate-180')} aria-hidden />
          </Button>
        }
      >
        {open ? (
          <div id={bodyId} className="overflow-hidden rounded-xl border border-emerald-200/60 bg-white/70 backdrop-blur-sm dark:border-violet-500/20 dark:bg-slate-950/50">
            <p className="flex items-center gap-1.5 border-b border-emerald-100/80 bg-gradient-to-r from-emerald-50/80 to-violet-50/80 px-3 py-2 text-caption text-muted-foreground dark:border-violet-500/15 dark:from-emerald-950/40 dark:to-violet-950/40">
              <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {h.disclaimer}
            </p>

            <div className="max-h-[28rem] space-y-5 overflow-y-auto px-3 py-3" aria-live="polite">
              <section className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-semibold text-foreground">{h.dailyBriefing}</h3>
                  <Button type="button" size="sm" variant={briefing ? 'outline' : 'default'} disabled={loadingBriefing} onClick={() => void loadBriefing()}>
                    {loadingBriefing ? copy.loadingBriefing : copy.generateBriefing}
                  </Button>
                </div>
                {loadingBriefing ? (
                  <RowsSkeleton rows={3} label={copy.loadingBriefing} />
                ) : briefing ? (
                  <AssistResult payload={briefing} />
                ) : (
                  <p className="text-caption text-muted-foreground">{copy.briefingHint}</p>
                )}
              </section>

              {loadingAsk ? <RowsSkeleton rows={2} label={copy.asking} /> : answer ? (
                <section className="space-y-2 border-t border-border pt-4">
                  {answer.question ? <p className="text-caption font-medium text-muted-foreground">{answer.question}</p> : null}
                  <AssistResult payload={answer} />
                </section>
              ) : null}

              {error ? (
                <p className="text-base text-rose-700 dark:text-rose-300" role="alert">
                  {error}
                </p>
              ) : null}

              <p className="text-caption text-muted-foreground">{h.namesHidden}</p>
            </div>

            <div className="border-t border-emerald-100/80 px-3 py-3 dark:border-violet-500/15">
              <p className="mb-1.5 text-caption font-medium text-muted-foreground">{h.suggestionsLabel}</p>
              <div className="mb-2 flex flex-wrap gap-1.5">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={loadingAsk}
                    onClick={() => {
                      setQuestion(s);
                      void ask(s);
                    }}
                    className={cn(
                      'rounded-full border border-emerald-200/70 bg-white/60 px-2.5 py-1 text-caption text-foreground hover:border-violet-300 hover:bg-violet-50/70 disabled:opacity-50 dark:border-violet-500/25 dark:bg-white/5 dark:hover:bg-violet-500/10',
                      FOCUS_RING,
                    )}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void ask(question);
                }}
              >
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder={copy.askPlaceholder}
                  aria-label={copy.askTitle}
                  className="min-h-10 w-full flex-1 rounded-lg border border-emerald-200/70 bg-white/80 px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40 dark:border-violet-500/25 dark:bg-slate-950/60"
                />
                <Button
                  type="submit"
                  size="icon"
                  className="juria-aura-btn h-10 w-10 shrink-0 border-0 text-white hover:opacity-95"
                  disabled={loadingAsk || question.trim().length < 2}
                  aria-label={copy.askCta}
                >
                  <Send className="h-4 w-4 rtl:-scale-x-100" aria-hidden />
                </Button>
              </form>
              <p className="mt-1 text-caption text-muted-foreground">{copy.askHint}</p>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setOpen(true);
                  setQuestion(s);
                  void ask(s);
                }}
                className={cn(
                  'rounded-full border border-emerald-200/70 bg-white/50 px-2.5 py-1 text-caption text-foreground hover:border-violet-300 hover:bg-violet-50/70 dark:border-violet-500/25 dark:bg-white/5 dark:hover:bg-violet-500/10',
                  FOCUS_RING,
                )}
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </DashboardCard>
    </div>
  );
}
