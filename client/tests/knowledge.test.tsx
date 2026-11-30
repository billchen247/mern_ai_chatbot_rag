import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { DocumentList } from '../src/components/DocumentList';
import { KnowledgePage } from '../src/pages/KnowledgePage';
import { json, stubFetch } from './helpers';

const doc = (over: object) => ({ id: 'd', knowledgeBaseId: 'kb1', name: 'a.txt', size: 2048, status: 'completed', error: null, chunkCount: 3, createdAt: '', ...over });

describe('document status', () => {
  it('shows processing, completed and failed states', () => {
    render(
      <DocumentList
        loading={false}
        error={null}
        onRemove={() => undefined}
        docs={[
          doc({ id: '1', name: 'p.txt', status: 'processing' }) as any,
          doc({ id: '2', name: 'c.txt' }) as any,
          doc({ id: '3', name: 'f.txt', status: 'failed', error: 'No extractable text found' }) as any,
        ]}
      />,
    );
    expect(screen.getByTestId('status-p.txt')).toHaveTextContent('processing');
    expect(screen.getByTestId('status-c.txt')).toHaveTextContent('completed');
    expect(screen.getByText('3 chunks', { exact: false })).toBeInTheDocument();
    expect(screen.getByTestId('status-f.txt')).toHaveTextContent('failed');
    expect(screen.getByText('No extractable text found')).toBeInTheDocument();
  });

  it('shows an empty state', () => {
    render(<DocumentList docs={[]} loading={false} error={null} onRemove={() => undefined} />);
    expect(screen.getByText(/No documents yet/)).toBeInTheDocument();
  });
});

describe('knowledge base page', () => {
  it('lists knowledge bases with their documents and statuses', async () => {
    stubFetch((url) => {
      if (url.endsWith('/knowledge-bases')) return json({ items: [{ id: 'kb1', name: 'Atlas KB', description: '', documentCount: 1, createdAt: '' }] });
      if (url.endsWith('/knowledge-bases/kb1/documents')) return json({ items: [doc({ status: 'completed' })] });
    });
    render(
      <MemoryRouter initialEntries={['/knowledge/kb1']}>
        <Routes>
          <Route path="/knowledge/:kbId?" element={<KnowledgePage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { name: 'Atlas KB' })).toBeInTheDocument();
    expect(await screen.findByTestId('status-a.txt')).toHaveTextContent('completed');
    await userEvent.click(screen.getByRole('button', { name: 'Delete Atlas KB' }));
    expect(screen.getByText(/Delete “Atlas KB”/)).toBeInTheDocument();
  });
});
