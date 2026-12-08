import React, { Children, Fragment } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '@/lib/utils';
import { firstStrongDir } from '@/components/juria/workspace/juriaLayout';

function LegalInline({ text }: { text: string }) {
  const re = /(Art\.\s*\d+[\w\s.]*(?:CGI)?|Dahir du[^\n]+)/gi;
  const parts = text.split(re);
  return (
    <>
      {parts.map((part, i) => {
        if (/^Art\./i.test(part)) {
          return (
            <span
              key={i}
              className="inline-flex items-center rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-medium text-indigo-800 ring-1 ring-indigo-200/80 dark:bg-indigo-950/50 dark:text-indigo-200 dark:ring-indigo-800"
            >
              {part}
            </span>
          );
        }
        if (/^Dahir/i.test(part)) {
          return (
            <span
              key={i}
              className="inline-flex items-center rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-medium text-sky-900 ring-1 ring-sky-200/80 dark:bg-sky-950/40 dark:text-sky-200 dark:ring-sky-800"
            >
              {part}
            </span>
          );
        }
        return <Fragment key={i}>{part}</Fragment>;
      })}
    </>
  );
}

function mapTextChildren(children: React.ReactNode): React.ReactNode {
  return Children.map(children, (child) => {
    if (typeof child === 'string') return <LegalInline text={child} />;
    return child;
  });
}

export function JuriaMarkdown({ content, className }: { content: string; className?: string }) {
  const dir = firstStrongDir(content);
  return (
    <div dir={dir} className={cn('text-[15px] leading-[1.7]', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => (
            <p dir="auto" className="mb-2 text-[15px] leading-[1.7] text-slate-800 last:mb-0 dark:text-slate-100">
              {mapTextChildren(children)}
            </p>
          ),
          ul: ({ children }) => (
            <ul className="mb-2 list-disc ps-5 text-[15px] leading-[1.7] text-slate-800 marker:text-slate-400 dark:text-slate-100">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="mb-2 list-decimal ps-5 text-[15px] leading-[1.7] text-slate-800 marker:text-slate-500 dark:text-slate-100">{children}</ol>
          ),
          li: ({ children }) => <li dir="auto" className="mb-1">{mapTextChildren(children)}</li>,
          strong: ({ children }) => <strong className="font-semibold text-slate-900 dark:text-white">{children}</strong>,
          h1: ({ children }) => <h3 className="mb-1 text-sm font-semibold">{children}</h3>,
          h2: ({ children }) => <h4 className="mb-1 text-sm font-semibold">{children}</h4>,
          h3: ({ children }) => <h5 className="mb-1 text-[13px] font-semibold">{children}</h5>,
          code: ({ className: c, children }) => {
            const inline = !c?.includes('language-');
            if (inline) {
              return (
                <code dir="ltr" className="inline-block rounded bg-slate-100 px-1 py-0.5 font-mono text-[12px] text-slate-900 dark:bg-slate-800 dark:text-slate-100">
                  <bdi>{children}</bdi>
                </code>
              );
            }
            return (
              <div className="mb-2 overflow-x-auto">
                <pre dir="ltr" className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[12px] dark:border-slate-700 dark:bg-slate-900">
                  <code className="font-mono">{children}</code>
                </pre>
              </div>
            );
          },
          blockquote: ({ children }) => (
            <blockquote className="border-s-2 border-indigo-300 ps-3 text-[15px] italic leading-[1.7] text-slate-600 dark:border-indigo-600 dark:text-slate-300">
              {mapTextChildren(children)}
            </blockquote>
          ),
          table: ({ children }) => (
            <div className="mb-2 overflow-x-auto">
              <table className="w-full border-collapse text-start text-[13px]">{children}</table>
            </div>
          ),
          th: ({ children }) => <th className="border border-slate-200 px-2 py-1 text-start font-semibold dark:border-slate-700">{children}</th>,
          td: ({ children }) => (
            <td dir="auto" className="border border-slate-200 px-2 py-1 align-top dark:border-slate-700">
              <bdi>{children}</bdi>
            </td>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
