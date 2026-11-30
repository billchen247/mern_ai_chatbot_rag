import { useNavigate, useParams } from 'react-router-dom';
import { DocumentList } from '../components/DocumentList';
import { DocumentUploader } from '../components/DocumentUploader';
import { KnowledgeBaseList } from '../components/KnowledgeBaseList';
import { useKnowledgeBases } from '../hooks/useCatalog';
import { useDocuments } from '../hooks/useDocuments';

export function KnowledgePage() {
  const { kbId } = useParams();
  const navigate = useNavigate();
  const kbs = useKnowledgeBases();
  const documents = useDocuments(kbId);
  const active = kbs.items.find((k) => k.id === kbId);

  return (
    <div className="grid h-full gap-6 overflow-y-auto p-4 md:grid-cols-[18rem_1fr]">
      <section aria-label="Knowledge bases">
        <h1 className="mb-3 text-lg font-semibold">Knowledge bases</h1>
        <KnowledgeBaseList
          items={kbs.items}
          loading={kbs.loading}
          error={kbs.error}
          activeId={kbId}
          onCreate={async (name) => navigate(`/knowledge/${(await kbs.create(name)).id}`)}
          onRename={kbs.rename}
          onDelete={async (id) => {
            await kbs.remove(id);
            if (id === kbId) navigate('/knowledge');
          }}
        />
      </section>
      <section aria-label="Documents" className="space-y-4">
        {!kbId || !active ? (
          <p className="mt-10 text-center text-slate-500">Select or create a knowledge base to manage its documents.</p>
        ) : (
          <>
            <h2 className="text-lg font-semibold">{active.name}</h2>
            <DocumentUploader
              onUpload={async (files) => {
                await documents.upload(files);
                void kbs.refresh();
              }}
            />
            <DocumentList
              docs={documents.docs}
              loading={documents.loading}
              error={documents.error}
              onRemove={async (id) => {
                await documents.remove(id);
                void kbs.refresh();
              }}
            />
          </>
        )}
      </section>
    </div>
  );
}
