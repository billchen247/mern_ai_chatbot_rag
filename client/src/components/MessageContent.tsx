import type { SourceRef } from '../../../shared/contracts';

interface Props {
  content: string;
  sources: SourceRef[];
  onOpenSource(source: SourceRef): void;
}

/** Renders text, turning validated [S#] markers into clickable source references. */
export function MessageContent({ content, sources, onOpenSource }: Props) {
  const parts = content.split(/(\[S\d+\])/g);
  return (
    <p className="whitespace-pre-wrap break-words">
      {parts.map((part, i) => {
        const id = part.match(/^\[(S\d+)\]$/)?.[1];
        const source = id ? sources.find((s) => s.sourceId === id) : undefined;
        if (!source) return <span key={i}>{part}</span>;
        return (
          <button
            key={i}
            type="button"
            aria-label={`Open source ${source.sourceId}`}
            title={`${source.documentName}${source.page ? `, page ${source.page}` : ''}`}
            onClick={() => onOpenSource(source)}
            className="mx-0.5 rounded bg-indigo-100 px-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-200"
          >
            {part}
          </button>
        );
      })}
    </p>
  );
}
