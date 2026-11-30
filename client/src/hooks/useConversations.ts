import { useCallback, useEffect, useState } from 'react';
import type { ConversationDto } from '../../../shared/contracts';
import { conversationsApi } from '../api/endpoints';

export function useConversations() {
  const [items, setItems] = useState<ConversationDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setItems((await conversationsApi.list()).items);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const create = useCallback(async () => {
    const c = await conversationsApi.create();
    setItems((prev) => [c, ...prev]);
    return c;
  }, []);

  const rename = useCallback(async (id: string, title: string) => {
    const c = await conversationsApi.rename(id, title);
    setItems((prev) => prev.map((x) => (x.id === id ? c : x)));
  }, []);

  const remove = useCallback(async (id: string) => {
    await conversationsApi.remove(id);
    setItems((prev) => prev.filter((x) => x.id !== id));
  }, []);

  return { items, loading, error, refresh, create, rename, remove };
}
