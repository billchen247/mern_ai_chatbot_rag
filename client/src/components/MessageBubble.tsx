import type { MessageDto, SourceRef } from '../../../shared/contracts';
import { MessageContent } from './MessageContent';

export function MessageBubble({ message, onOpenSource }: { message: MessageDto; onOpenSource(s: SourceRef): void }) {
  const mine = message.role === 'user';
  return (
    <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`} data-testid={`message-${message.role}`}>
      <div className={`max-w-[85%] rounded-2xl px-4 py-2 text-sm shadow-sm ${mine ? 'bg-indigo-600 text-white' : 'border border-slate-200 bg-white'}`}>
        {message.content === '' && message.status === 'streaming' ? (
          <span className="text-slate-400">Thinking…</span>
        ) : mine ? (
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        ) : (
          <MessageContent content={message.content} sources={message.sources} onOpenSource={onOpenSource} />
        )}
        {!mine && message.status === 'partial' && <p className="mt-1 text-xs text-amber-600">Stopped — partial response</p>}
        {!mine && message.status === 'error' && <p className="mt-1 text-xs text-red-600">This response failed.</p>}
        {!mine && message.status === 'complete' && message.sources.length > 0 && (
          <p className="mt-1 text-xs text-slate-500">
            Sources: {message.sources.map((s) => `${s.sourceId} ${s.documentName}`).join(', ')}
          </p>
        )}
      </div>
    </div>
  );
}
