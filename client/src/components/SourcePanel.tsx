import type { SourceRef } from '../../../shared/contracts';

export function SourcePanel({ source, onClose }: { source: SourceRef; onClose(): void }) {
  return (
    <aside aria-label="Source preview" className="w-full shrink-0 border-t border-slate-200 bg-white p-4 lg:w-80 lg:border-l lg:border-t-0">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">
            {source.sourceId} · {source.documentName}
          </h2>
          <p className="text-xs text-slate-500">
            {source.page ? `Page ${source.page} · ` : ''}relevance {Math.round(source.score * 100)}%
          </p>
        </div>
        <button aria-label="Close source preview" className="rounded px-2 text-slate-500 hover:bg-slate-100" onClick={onClose}>
          ✕
        </button>
      </div>
      <blockquote data-testid="source-content" className="mt-3 max-h-64 overflow-y-auto whitespace-pre-wrap rounded-md bg-slate-50 p-3 text-sm text-slate-700 lg:max-h-[70vh]">
        {source.content}
      </blockquote>
    </aside>
  );
}
