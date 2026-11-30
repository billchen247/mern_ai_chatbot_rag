const iso = (d) => new Date(d).toISOString();
export const toUserDto = (u) => ({ id: String(u._id), email: u.email, name: u.name });
export const toConversationDto = (c) => ({
    id: String(c._id),
    title: c.title,
    createdAt: iso(c.createdAt),
    updatedAt: iso(c.updatedAt),
});
export const toMessageDto = (m) => ({
    id: String(m._id),
    conversationId: String(m.conversationId),
    role: m.role,
    content: m.content,
    status: m.status,
    mode: m.mode,
    knowledgeBaseId: m.knowledgeBaseId ? String(m.knowledgeBaseId) : null,
    providerId: m.providerId ?? null,
    modelId: m.modelId ?? null,
    sources: (m.sources ?? []).map((s) => ({
        sourceId: s.sourceId,
        documentId: s.documentId,
        documentName: s.documentName,
        chunkId: s.chunkId,
        page: s.page ?? null,
        content: s.content,
        score: s.score,
    })),
    createdAt: iso(m.createdAt),
});
export const toKnowledgeBaseDto = (kb, documentCount) => ({
    id: String(kb._id),
    name: kb.name,
    description: kb.description ?? '',
    documentCount,
    createdAt: iso(kb.createdAt),
});
export const toDocumentDto = (d) => ({
    id: String(d._id),
    knowledgeBaseId: String(d.knowledgeBaseId),
    name: d.name,
    size: d.size,
    status: d.status,
    error: d.error ?? null,
    chunkCount: d.chunkCount ?? 0,
    createdAt: iso(d.createdAt),
});
