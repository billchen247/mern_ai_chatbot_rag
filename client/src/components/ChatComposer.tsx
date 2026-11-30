import { useState, type FormEvent, type KeyboardEvent } from 'react';
import type { ChatMode, KnowledgeBaseDto, ProviderInfo } from '../../../shared/contracts';
import { ModelSelector } from './ModelSelector';

export interface ChatSettings {
  providerId: string;
  modelId: string;
  mode: ChatMode;
  knowledgeBaseId: string;
}

interface Props {
  providers: ProviderInfo[];
  knowledgeBases: KnowledgeBaseDto[];
  settings: ChatSettings;
  onSettings(s: ChatSettings): void;
  streaming: boolean;
  onSend(text: string): void;
  onStop(): void;
}

export function ChatComposer({ providers, knowledgeBases, settings, onSettings, streaming, onSend, onStop }: Props) {
  const [text, setText] = useState('');
  const knowledgeMissing = settings.mode === 'knowledge' && !settings.knowledgeBaseId;
  const canSend = text.trim().length > 0 && !streaming && !knowledgeMissing && !!settings.modelId;

  function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!canSend) return;
    onSend(text.trim());
    setText('');
  }
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) submit(e);
  };

  return (
    <form onSubmit={submit} className="space-y-2 border-t border-slate-200 bg-white p-3">
      <div className="flex flex-wrap items-center gap-3">
        <ModelSelector
          providers={providers}
          providerId={settings.providerId}
          modelId={settings.modelId}
          onChange={(providerId, modelId) => onSettings({ ...settings, providerId, modelId })}
        />
        <label className="text-xs text-slate-600">
          <span className="mr-1">Mode</span>
          <select
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
            value={settings.mode}
            onChange={(e) => onSettings({ ...settings, mode: e.target.value as ChatMode })}
          >
            <option value="general">General chat</option>
            <option value="knowledge">Knowledge base</option>
          </select>
        </label>
        {settings.mode === 'knowledge' && (
          <label className="text-xs text-slate-600">
            <span className="mr-1">Knowledge base</span>
            <select
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
              value={settings.knowledgeBaseId}
              onChange={(e) => onSettings({ ...settings, knowledgeBaseId: e.target.value })}
            >
              <option value="">Select…</option>
              {knowledgeBases.map((kb) => (
                <option key={kb.id} value={kb.id}>
                  {kb.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {settings.mode === 'knowledge' && knowledgeBases.length === 0 && (
        <p className="text-xs text-amber-700">You have no knowledge bases yet. Create one on the Knowledge bases page.</p>
      )}
      <div className="flex gap-2">
        <textarea
          aria-label="Message"
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          placeholder="Type your message…"
          className="flex-1 resize-none rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
        />
        {streaming ? (
          <button type="button" onClick={onStop} className="self-end rounded-md bg-slate-700 px-4 py-2 text-sm font-medium text-white">
            Stop
          </button>
        ) : (
          <button type="submit" disabled={!canSend} className="self-end rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
            Send
          </button>
        )}
      </div>
    </form>
  );
}
