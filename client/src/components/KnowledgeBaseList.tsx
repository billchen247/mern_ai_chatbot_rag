import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { KnowledgeBaseDto } from '../../../shared/contracts';

interface Props {
  items: KnowledgeBaseDto[];
  loading: boolean;
  error: string | null;
  activeId?: string;
  onCreate(name: string): Promise<void>;
  onRename(id: string, name: string): Promise<void>;
  onDelete(id: string): Promise<void>;
}

export function KnowledgeBaseList({ items, loading, error, activeId, onCreate, onRename, onDelete }: Props) {
  const [name, setName] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [confirming, setConfirming] = useState<string | null>(null);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await onCreate(name.trim());
      setName('');
      setFormError(null);
    } catch (err) {
      setFormError((err as Error).message);
    }
  }

  return (
    <div className="space-y-3">
      <form onSubmit={create} className="flex gap-2">
        <input
          aria-label="New knowledge base name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New knowledge base"
          className="min-w-0 flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-sm"
        />
        <button className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white">Create</button>
      </form>
      {formError && <p role="alert" className="text-sm text-red-600">{formError}</p>}
      {loading && <p className="text-sm text-slate-500">Loading…</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {!loading && !error && items.length === 0 && <p className="text-sm text-slate-500">No knowledge bases yet.</p>}
      <ul className="space-y-1">
        {items.map((kb) => (
          <li key={kb.id} className={`rounded-md border ${kb.id === activeId ? 'border-indigo-300 bg-indigo-50' : 'border-slate-200 bg-white'}`}>
            {editing === kb.id ? (
              <input
                autoFocus
                aria-label="Knowledge base name"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={async () => {
                  setEditing(null);
                  if (draft.trim() && draft.trim() !== kb.name) await onRename(kb.id, draft.trim());
                }}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                className="w-full rounded-md px-3 py-2 text-sm"
              />
            ) : confirming === kb.id ? (
              <div className="flex items-center justify-between p-2 text-sm">
                <span>Delete “{kb.name}” and its documents?</span>
                <span className="flex gap-1">
                  <button className="rounded bg-red-600 px-2 py-0.5 text-white" onClick={() => (setConfirming(null), void onDelete(kb.id))}>
                    Yes
                  </button>
                  <button className="rounded border px-2 py-0.5" onClick={() => setConfirming(null)}>
                    No
                  </button>
                </span>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 p-2">
                <Link to={`/knowledge/${kb.id}`} className="min-w-0 flex-1 truncate text-sm font-medium">
                  {kb.name}
                  <span className="ml-2 text-xs font-normal text-slate-500">{kb.documentCount} docs</span>
                </Link>
                <span className="flex gap-0.5 text-xs">
                  <button aria-label={`Rename ${kb.name}`} className="rounded px-1.5 py-0.5 text-slate-500 hover:bg-slate-200" onClick={() => (setDraft(kb.name), setEditing(kb.id))}>
                    ✎
                  </button>
                  <button aria-label={`Delete ${kb.name}`} className="rounded px-1.5 py-0.5 text-slate-500 hover:bg-slate-200" onClick={() => setConfirming(kb.id)}>
                    🗑
                  </button>
                </span>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
