import { useEffect, useRef } from 'react';
import type { MessageDto, SourceRef } from '../../../shared/contracts';
import { MessageBubble } from './MessageBubble';

interface Props {
  messages: MessageDto[];
  loading: boolean;
  error: string | null;
  onOpenSource(s: SourceRef): void;
}

export function MessageList({ messages, loading, error, onOpenSource }: Props) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [messages]);

  return (
    <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
      {loading && <p className="text-sm text-slate-500">Loading messages…</p>}
      {!loading && messages.length === 0 && (
        <div className="mt-16 text-center text-slate-500">
          <p className="text-lg font-medium">Ask anything</p>
          <p className="text-sm">Use general chat, or switch to a knowledge base to get cited answers from your documents.</p>
        </div>
      )}
      {messages.map((m) => (
        <MessageBubble key={m.id} message={m} onOpenSource={onOpenSource} />
      ))}
      {error && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <div ref={endRef} />
    </div>
  );
}
