import React from 'react';
import { useAppTranslation } from '@/i18n';

type BoundaryState = { error: Error | null };

class Boundary extends React.Component<{ children: React.ReactNode; fallback: React.ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  render() {
    if (this.state.error) return this.props.fallback;
    return this.props.children;
  }
}

export function PaneBoundary({ children }: { children: React.ReactNode }) {
  const { t } = useAppTranslation();
  const w = t.juria.workspace;
  return (
    <Boundary
      fallback={
        <div role="alert" className="flex min-h-[160px] flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm font-medium text-slate-800 dark:text-white">{w.unavailableTitle}</p>
          <p className="max-w-sm text-[13px] text-slate-500">{w.unavailableBody}</p>
        </div>
      }
    >
      {children}
    </Boundary>
  );
}
