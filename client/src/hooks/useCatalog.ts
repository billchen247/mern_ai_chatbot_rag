import { useEffect, useState } from 'react';
import type { KnowledgeBaseDto, ProviderInfo } from '../../../shared/contracts';
import { knowledgeApi, modelsApi } from '../api/endpoints';

export function useModels() {
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    modelsApi.list().then(setProviders).catch((e) => setError((e as Error).message));
  }, []);
  return { providers, error };
}

export function useKnowledgeBases() {
  const [items, setItems] = useState<KnowledgeBaseDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = () =>
    knowledgeApi
      .list()
      .then((r) => (setItems(r), setError(null)))
      .catch((e) => setError((e as Error).message))
      .finally(() => setLoading(false));

  useEffect(() => {
    void refresh();
  }, []);

  return {
    items,
    loading,
    error,
    refresh,
    async create(name: string, description?: string) {
      const kb = await knowledgeApi.create(name, description);
      setItems((p) => [kb, ...p]);
      return kb;
    },
    async rename(id: string, name: string) {
      const kb = await knowledgeApi.rename(id, name);
      setItems((p) => p.map((x) => (x.id === id ? kb : x)));
    },
    async remove(id: string) {
      await knowledgeApi.remove(id);
      setItems((p) => p.filter((x) => x.id !== id));
    },
  };
}
