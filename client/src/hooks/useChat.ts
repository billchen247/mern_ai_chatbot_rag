import { useCallback, useEffect, useRef, useState } from 'react';
import type { MessageDto, SendMessageRequest } from '../../../shared/contracts';
import { conversationsApi, streamMessage } from '../api/endpoints';

const tempId = () => `tmp-${Math.random().toString(36).slice(2)}`;

export function useChat(conversationId: string | undefined, onSettled?: () => void) {
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const skipLoadFor = useRef<string | null>(null);

  useEffect(() => {
    abortRef.current?.abort();
    setError(null);
    if (!conversationId) {
      setMessages([]);
      return;
    }
    if (skipLoadFor.current === conversationId) {
      skipLoadFor.current = null; // conversation was just created by send(); keep local stream state
      return;
    }
    let cancelled = false;
    setLoading(true);
    conversationsApi
      .messages(conversationId)
      .then((page) => !cancelled && setMessages(page.items))
      .catch((e) => !cancelled && setError((e as Error).message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [conversationId]);

  const patchAssistant = (id: string, patch: (m: MessageDto) => MessageDto) =>
    setMessages((prev) => prev.map((m) => (m.id === id ? patch(m) : m)));

  /** Send a message to `targetConversationId` (may be newly created and not yet in the URL). */
  const send = useCallback(
    async (targetConversationId: string, req: SendMessageRequest, isNewConversation = false) => {
      if (isNewConversation) skipLoadFor.current = targetConversationId;
      const base = {
        conversationId: targetConversationId,
        mode: req.mode,
        knowledgeBaseId: req.knowledgeBaseId ?? null,
        providerId: req.providerId,
        modelId: req.modelId,
        sources: [],
        createdAt: new Date().toISOString(),
      };
      const userMsg: MessageDto = { ...base, id: tempId(), role: 'user', content: req.content, status: 'complete' };
      const assistantId = tempId();
      const assistantMsg: MessageDto = { ...base, id: assistantId, role: 'assistant', content: '', status: 'streaming' };
      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      setError(null);
      setStreaming(true);
      const controller = new AbortController();
      abortRef.current = controller;
      let currentId = assistantId;
      try {
        for await (const ev of streamMessage(targetConversationId, req, controller.signal)) {
          if (ev.event === 'delta') {
            const id = currentId;
            patchAssistant(id, (m) => ({ ...m, content: m.content + ev.data.text }));
          } else if (ev.event === 'done') {
            const id = currentId;
            currentId = ev.data.messageId;
            patchAssistant(id, (m) => ({ ...m, id: ev.data.messageId, content: ev.data.content, sources: ev.data.sources, status: 'complete' }));
          } else {
            const id = currentId;
            patchAssistant(id, (m) => ({ ...m, status: 'error' }));
            setError(ev.data.message);
          }
        }
      } catch (e) {
        const aborted = (e as Error).name === 'AbortError';
        patchAssistant(currentId, (m) => ({ ...m, status: aborted ? 'partial' : 'error' }));
        if (!aborted) setError((e as Error).message);
      } finally {
        setStreaming(false);
        abortRef.current = null;
        onSettled?.();
      }
    },
    [onSettled],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);
  return { messages, loading, streaming, error, send, stop };
}
