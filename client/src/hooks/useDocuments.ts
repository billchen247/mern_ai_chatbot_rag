import { useCallback, useEffect, useState } from 'react';
import type { DocumentDto } from '../../../shared/contracts';
import { knowledgeApi } from '../api/endpoints';

const POLL_MS = 1500;

/** Documents of one knowledge base; polls while any document is still pending/processing. */
export function useDocuments(kbId: string | undefined) {
  const [docs, setDocs] = useState<DocumentDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!kbId) return;
    try {
      setDocs(await knowledgeApi.documents(kbId));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [kbId]);

  useEffect(() => {
    setDocs([]);
    if (!kbId) return;
    setLoading(true);
    refresh().finally(() => setLoading(false));
  }, [kbId, refresh]);

  const active = docs.some((d) => d.status === 'pending' || d.status === 'processing');
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [active, refresh]);

  return {
    docs,
    loading,
    error,
    refresh,
    async upload(files: File[]) {
      if (!kbId) return;
      const created = await knowledgeApi.upload(kbId, files);
      setDocs((prev) => [...created, ...prev]);
    },
    async remove(docId: string) {
      if (!kbId) return;
      await knowledgeApi.removeDocument(kbId, docId);
      setDocs((prev) => prev.filter((d) => d.id !== docId));
    },
  };
}
