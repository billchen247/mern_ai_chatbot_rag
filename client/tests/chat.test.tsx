import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ChatPage } from '../src/pages/ChatPage';
import { json, sseResponse, stubFetch } from './helpers';

const providers = [
  { id: 'openai', displayName: 'OpenAI', available: true, capabilities: { chat: true, streaming: true, embedding: true }, models: [{ id: 'gpt-4o-mini', displayName: 'GPT-4o mini' }] },
  { id: 'gemini', displayName: 'Google Gemini', available: false, unavailableReason: 'Set GEMINI_API_KEY', capabilities: { chat: true, streaming: true, embedding: false }, models: [{ id: 'gemini-2.5-flash', displayName: 'Gemini Flash' }] },
];
const source = { sourceId: 'S1', documentId: 'd1', documentName: 'atlantis.txt', chunkId: 'c1', page: 2, content: 'Poseidonia is the capital of Atlantis.', score: 0.9 };

function renderChat() {
  return render(
    <MemoryRouter initialEntries={['/chat/c1']}>
      <Routes>
        <Route path="/chat/:conversationId?" element={<ChatPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

const baseRoutes = (url: string) => {
  if (url.includes('/conversations/c1/messages?')) return json({ items: [], nextCursor: null });
  if (url.includes('/conversations?')) return json({ items: [{ id: 'c1', title: 'Chat', createdAt: '', updatedAt: '' }], nextCursor: null });
  if (url.endsWith('/models')) return json({ providers });
  if (url.endsWith('/knowledge-bases')) return json({ items: [{ id: 'kb1', name: 'Atlas KB', description: '', documentCount: 1, createdAt: '' }] });
};

describe('chat interaction', () => {
  it('streams a general reply token by token and marks unavailable providers', async () => {
    stubFetch(
      (url, init) =>
        url.endsWith('/conversations/c1/messages') && init.method === 'POST'
          ? sseResponse(['event: delta\ndata: {"text":"Hel', 'lo "}\n\nevent: delta\ndata: {"text":"world"}\n\n', 'event: done\ndata: {"messageId":"m1","content":"Hello world","sources":[]}\n\n'])
          : undefined,
      baseRoutes,
    );
    renderChat();
    expect(await screen.findByRole('option', { name: /Google Gemini \(unavailable\)/ })).toBeDisabled();

    await userEvent.type(screen.getByLabelText('Message'), 'Say hi');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Hello world')).toBeInTheDocument();
    expect(screen.getByText('Say hi')).toBeInTheDocument();
  });

  it('renders clickable citations and previews the cited source', async () => {
    let body: any;
    stubFetch(
      (url, init) => {
        if (url.endsWith('/conversations/c1/messages') && init.method === 'POST') {
          body = JSON.parse(String(init.body));
          return sseResponse([
            'event: delta\ndata: {"text":"Poseidonia [S1]"}\n\n',
            `event: done\ndata: ${JSON.stringify({ messageId: 'm2', content: 'Poseidonia [S1] and bogus [S7]', sources: [source] })}\n\n`,
          ]);
        }
      },
      baseRoutes,
    );
    renderChat();
    await screen.findByRole('option', { name: 'Atlas KB' }).catch(() => undefined);
    await userEvent.selectOptions(await screen.findByLabelText('Mode'), 'knowledge');
    await userEvent.selectOptions(await screen.findByLabelText('Knowledge base'), 'kb1');
    await userEvent.type(screen.getByLabelText('Message'), 'Capital?');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    const cite = await screen.findByRole('button', { name: 'Open source S1' });
    expect(body).toMatchObject({ mode: 'knowledge', knowledgeBaseId: 'kb1', providerId: 'openai', modelId: 'gpt-4o-mini' });
    // Unvalidated [S7] stays plain text (not clickable)
    expect(screen.queryByRole('button', { name: 'Open source S7' })).toBeNull();

    await userEvent.click(cite);
    expect(screen.getByRole('complementary', { name: 'Source preview' })).toBeInTheDocument();
    expect(screen.getByTestId('source-content')).toHaveTextContent('Poseidonia is the capital of Atlantis.');
    await waitFor(() => expect(screen.getByText(/Page 2/)).toBeInTheDocument());
  });

  it('shows stream errors', async () => {
    stubFetch(
      (url, init) =>
        url.endsWith('/conversations/c1/messages') && init.method === 'POST'
          ? sseResponse(['event: error\ndata: {"code":"PROVIDER_ERROR","message":"The AI provider returned an error."}\n\n'])
          : undefined,
      baseRoutes,
    );
    renderChat();
    await userEvent.type(await screen.findByLabelText('Message'), 'hi');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The AI provider returned an error.');
  });
});
