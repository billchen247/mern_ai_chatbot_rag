import type { ProviderInfo } from '../../../shared/contracts';

interface Props {
  providers: ProviderInfo[];
  providerId: string;
  modelId: string;
  onChange(providerId: string, modelId: string): void;
}

const select = 'rounded-md border border-slate-300 bg-white px-2 py-1 text-sm';

export function ModelSelector({ providers, providerId, modelId, onChange }: Props) {
  const provider = providers.find((p) => p.id === providerId);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="text-xs text-slate-600">
        <span className="mr-1">Provider</span>
        <select
          className={select}
          value={providerId}
          onChange={(e) => {
            const p = providers.find((x) => x.id === e.target.value)!;
            onChange(p.id, p.models[0]?.id ?? '');
          }}
        >
          {providers.map((p) => (
            <option key={p.id} value={p.id} disabled={!p.available}>
              {p.displayName}
              {p.available ? '' : ' (unavailable)'}
            </option>
          ))}
        </select>
      </label>
      <label className="text-xs text-slate-600">
        <span className="mr-1">Model</span>
        <select className={select} value={modelId} onChange={(e) => onChange(providerId, e.target.value)}>
          {provider?.models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.displayName}
            </option>
          ))}
        </select>
      </label>
      {providers.some((p) => !p.available) && (
        <span className="text-xs text-amber-700" title={providers.filter((p) => !p.available).map((p) => p.unavailableReason).join('\n')}>
          Some providers are not configured
        </span>
      )}
    </div>
  );
}
