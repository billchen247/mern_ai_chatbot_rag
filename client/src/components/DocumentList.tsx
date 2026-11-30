import type { DocumentDto, DocumentStatus } from '../../../shared/contracts';

const badge: Record<DocumentStatus, string> = {
  pending: 'bg-slate-100 text-slate-700',
  processing: 'bg-amber-100 text-amber-800',
  completed: 'bg-green-100 text-green-800',
  failed: 'bg-red-100 text-red-800',
};

interface Props {
  docs: DocumentDto[];
  loading: boolean;
  error: string | null;
  onRemove(id: string): void;
}

export function DocumentList({ docs, loading, error, onRemove }: Props) {
  if (loading) return <p className="text-sm text-slate-500">Loading documents…</p>;
  if (error) return <p role="alert" className="text-sm text-red-600">{error}</p>;
  if (docs.length === 0) return <p className="text-sm text-slate-500">No documents yet. Upload PDF, DOCX, TXT or Markdown files.</p>;
  return (
    <ul className="divide-y divide-slate-200 rounded-md border border-slate-200 bg-white">
      {docs.map((d) => (
        <li key={d.id} className="flex items-center justify-between gap-3 p-3 text-sm">
          <div className="min-w-0">
            <p className="truncate font-medium">{d.name}</p>
            <p className="text-xs text-slate-500">
              {(d.size / 1024).toFixed(1)} KB{d.status === 'completed' ? ` · ${d.chunkCount} chunks` : ''}
            </p>
            {d.status === 'failed' && d.error && <p className="text-xs text-red-600">{d.error}</p>}
          </div>
          <div className="flex items-center gap-2">
            <span data-testid={`status-${d.name}`} className={`rounded-full px-2 py-0.5 text-xs font-medium ${badge[d.status]}`}>
              {d.status}
            </span>
            <button aria-label={`Delete ${d.name}`} className="rounded px-2 text-slate-500 hover:bg-slate-100" onClick={() => onRemove(d.id)}>
              🗑
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}
