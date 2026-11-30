import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { ConversationDto } from '../../../shared/contracts';

interface Props {
  items: ConversationDto[];
  loading: boolean;
  error: string | null;
  activeId?: string;
  onNew(): void;
  onRename(id: string, title: string): Promise<void>;
  onDelete(id: string): Promise<void>;
}

export function ConversationSidebar({ items, loading, error, activeId, onNew, onRename, onDelete }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [confirming, setConfirming] = useState<string | null>(null);

  async function commitRename(id: string) {
    const title = draft.trim();
    setEditing(null);
    if (title) await onRename(id, title);
  }

  return (
    <nav aria-label="Conversations" className="flex h-full w-full flex-col border-r border-slate-200 bg-white md:w-64">
      <div className="p-3">
        <button onClick={onNew} className="w-full rounded-md bg-indigo-600 py-2 text-sm font-medium text-white hover:bg-indigo-700">
          + New conversation
        </button>
      </div>
      <ul className="flex-1 overflow-y-auto px-2 pb-2">
        {loading && <li className="p-2 text-sm text-slate-500">Loading…</li>}
        {error && <li className="p-2 text-sm text-red-600">{error}</li>}
        {!loading && !error && items.length === 0 && <li className="p-2 text-sm text-slate-500">No conversations yet.</li>}
        {items.map((c) => (
          <li key={c.id} className={`group mb-1 rounded-md ${c.id === activeId ? 'bg-indigo-50' : 'hover:bg-slate-50'}`}>
            {editing === c.id ? (
              <input
                autoFocus
                aria-label="Conversation title"
                className="w-full rounded-md border border-indigo-400 px-2 py-1 text-sm"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={() => void commitRename(c.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void commitRename(c.id);
                  if (e.key === 'Escape') setEditing(null);
                }}
              />
            ) : confirming === c.id ? (
              <div className="flex items-center justify-between gap-2 p-2 text-sm">
                <span>Delete?</span>
                <span className="flex gap-1">
                  <button
                    className="rounded bg-red-600 px-2 py-0.5 text-white"
                    onClick={async () => {
                      setConfirming(null);
                      await onDelete(c.id);
                    }}
                  >
                    Yes
                  </button>
                  <button className="rounded border px-2 py-0.5" onClick={() => setConfirming(null)}>
                    No
                  </button>
                </span>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-1 p-1.5">
                <Link to={`/chat/${c.id}`} className="min-w-0 flex-1 truncate px-1 text-sm" title={c.title}>
                  {c.title}
                </Link>
                <span className="flex shrink-0 gap-0.5 text-xs">
                  <button
                    aria-label={`Rename ${c.title}`}
                    className="rounded px-1.5 py-0.5 text-slate-500 hover:bg-slate-200"
                    onClick={() => (setDraft(c.title), setEditing(c.id))}
                  >
                    ✎
                  </button>
                  <button aria-label={`Delete ${c.title}`} className="rounded px-1.5 py-0.5 text-slate-500 hover:bg-slate-200" onClick={() => setConfirming(c.id)}>
                    🗑
                  </button>
                </span>
              </div>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}
