import { ImageIcon, Megaphone, PlayCircle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AnnouncementLearnMoreLink } from '@/components/dashboard/AnnouncementLearnMoreLink';
import type { DashboardAnnouncement } from '@/services/dashboard/api';
import { useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';
import { FOCUS_RING } from './dashboardStyles';

const TONE: Record<string, string> = {
  WARNING: 'border-amber-200 bg-amber-50/80 dark:border-amber-500/30 dark:bg-amber-500/10',
  MAINTENANCE: 'border-amber-200 bg-amber-50/80 dark:border-amber-500/30 dark:bg-amber-500/10',
  IMPORTANT: 'border-rose-200 bg-rose-50/80 dark:border-rose-500/30 dark:bg-rose-500/10',
  SUCCESS: 'border-emerald-200 bg-emerald-50/80 dark:border-emerald-500/30 dark:bg-emerald-500/10',
};
const DEFAULT_TONE = 'border-slate-200 bg-card dark:border-slate-800';

type Props = {
  announcement: DashboardAnnouncement;
  mediaUrl: string | null;
  onDismiss: () => void;
};

/** Compact announcement card with optional media preview — sits beside Needs attention. */
export default function AnnouncementBar({ announcement, mediaUrl, onDismiss }: Props) {
  const { t, enumLabel } = useAppTranslation();
  const d = t.dashboard;
  const kicker = enumLabel('announcementType', announcement.type) || d.announcementKicker;
  const isVideo = announcement.media_kind === 'VIDEO';
  const MediaIcon = isVideo ? PlayCircle : ImageIcon;
  const hasMedia = Boolean(mediaUrl && announcement.media_kind);

  return (
    <section
      role="region"
      aria-label={kicker}
      className={cn(
        'flex h-full min-w-0 flex-col overflow-hidden rounded-card border',
        TONE[announcement.type] ?? DEFAULT_TONE,
      )}
    >
      <div className="relative aspect-[16/10] shrink-0 overflow-hidden bg-slate-100 dark:bg-white/5">
        {hasMedia && !isVideo ? (
          <img
            src={mediaUrl!}
            alt=""
            className="h-full w-full object-cover"
          />
        ) : hasMedia && isVideo ? (
          <a
            href={mediaUrl!}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              'flex h-full w-full items-center justify-center bg-slate-900/90 text-white',
              FOCUS_RING,
            )}
            aria-label={announcement.title}
          >
            <PlayCircle className="h-10 w-10 opacity-90" aria-hidden />
          </a>
        ) : (
          <div className="flex h-full w-full items-center justify-center text-muted-foreground">
            <Megaphone className="h-8 w-8 opacity-40" aria-hidden />
          </div>
        )}
        {hasMedia && !isVideo && mediaUrl ? (
          <a
            href={mediaUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              'absolute inset-0',
              FOCUS_RING,
            )}
            aria-label={announcement.title}
          />
        ) : null}
        <Button
          type="button"
          variant="secondary"
          size="icon"
          className="absolute end-1.5 top-1.5 h-7 w-7 rounded-full bg-background/90 shadow-sm backdrop-blur-sm"
          onClick={onDismiss}
          aria-label={d.hideAnnouncement}
          title={d.hideAnnouncement}
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-1.5 p-2.5">
        <p className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">{kicker}</p>
        <h2 className="line-clamp-2 text-base font-semibold leading-snug text-foreground">{announcement.title}</h2>
        {announcement.message ? (
          <p className="line-clamp-3 text-caption leading-relaxed text-muted-foreground">{announcement.message}</p>
        ) : null}
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
          <AnnouncementLearnMoreLink
            url={announcement.link_url}
            label={announcement.link_label}
            fallbackLabel={d.learnMore}
            className={cn('text-caption font-medium text-jure-700 dark:text-jure-300', FOCUS_RING)}
          />
          {hasMedia ? (
            <span className="inline-flex items-center gap-1 text-caption text-muted-foreground">
              <MediaIcon className="h-3.5 w-3.5" aria-hidden />
            </span>
          ) : null}
        </div>
      </div>
    </section>
  );
}
