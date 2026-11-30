import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { SourceRef } from '../../../shared/contracts';
import { ChatComposer, type ChatSettings } from '../components/ChatComposer';
import { ConversationSidebar } from '../components/ConversationSidebar';
import { MessageList } from '../components/MessageList';
import { SourcePanel } from '../components/SourcePanel';
import { useKnowledgeBases, useModels } from '../hooks/useCatalog';
import { useChat } from '../hooks/useChat';
import { useConversations } from '../hooks/useConversations';

export function ChatPage() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const conversations = useConversations();
  const { providers, error: modelsError } = useModels();
  const kbs = useKnowledgeBases();
  const chat = useChat(conversationId, conversations.refresh);
  const [settings, setSettings] = useState<ChatSettings>({ providerId: '', modelId: '', mode: 'general', knowledgeBaseId: '' });
  const [source, setSource] = useState<SourceRef | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);

  // Default to the first available provider/model from the server catalog.
  useEffect(() => {
    if (settings.providerId || providers.length === 0) return;
    const p = providers.find((x) => x.available) ?? providers[0];
    setSettings((s) => ({ ...s, providerId: p.id, modelId: p.models[0]?.id ?? '' }));
  }, [providers, settings.providerId]);

  useEffect(() => setSource(null), [conversationId]);

  async function send(text: string) {
    setSendError(null);
    try {
      let id = conversationId;
      const isNew = !id;
      if (!id) {
        id = (await conversations.create()).id;
        navigate(`/chat/${id}`, { replace: true });
      }
      void chat.send(
        id,
        {
          content: text,
          providerId: settings.providerId,
          modelId: settings.modelId,
          mode: settings.mode,
          ...(settings.mode === 'knowledge' ? { knowledgeBaseId: settings.knowledgeBaseId } : {}),
        },
        isNew,
      );
    } catch (e) {
      setSendError((e as Error).message);
    }
  }

  return (
    <div className="flex h-full flex-col md:flex-row">
      <div className="hidden h-full md:block">
        <ConversationSidebar
          items={conversations.items}
          loading={conversations.loading}
          error={conversations.error}
          activeId={conversationId}
          onNew={async () => navigate(`/chat/${(await conversations.create()).id}`)}
          onRename={conversations.rename}
          onDelete={async (id) => {
            await conversations.remove(id);
            if (id === conversationId) navigate('/chat');
          }}
        />
      </div>
      <section className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <MessageList messages={chat.messages} loading={chat.loading} error={sendError ?? chat.error ?? modelsError} onOpenSource={setSource} />
          <ChatComposer
            providers={providers}
            knowledgeBases={kbs.items}
            settings={settings}
            onSettings={setSettings}
            streaming={chat.streaming}
            onSend={send}
            onStop={chat.stop}
          />
        </div>
        {source && <SourcePanel source={source} onClose={() => setSource(null)} />}
      </section>
    </div>
  );
}
