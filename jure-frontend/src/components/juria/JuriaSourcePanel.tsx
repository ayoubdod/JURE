import React from 'react';
import type { JuriaSourceHit } from '@/types/juria';
import { useAppTranslation } from '@/i18n';

export function JuriaSourcePanel({
  sources,
  onOpen,
}: {
  sources: JuriaSourceHit[];
  onOpen?: (s: JuriaSourceHit) => void;
}) {
  const { t, tf } = useAppTranslation();
  const src = t.juria.workspace.sources;
  if (!sources.length) return null;
  return (
    <div className="mt-3">
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{src.used}</p>
      <ol className="flex flex-wrap gap-1.5">
        {sources.map((s, i) => (
          <li key={`${s.document_id}-${i}`}>
            <button
              type="button"
              dir="auto"
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-start text-[12px] text-slate-700 hover:border-[#64499D]/40 hover:text-[#64499D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              onClick={() => onOpen?.(s)}
            >
              <bdi>
                {i + 1}. {s.document}
                {s.page ? ` · ${tf(src.page, { n: s.page })}` : ''}
              </bdi>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
