import { useRef, useState } from 'react';

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 10;

export function DocumentUploader({ onUpload }: { onUpload(files: File[]): Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onChange(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (files.length === 0) return;
    setError(null);
    if (files.length > MAX_FILES) return setError(`Select at most ${MAX_FILES} files at a time.`);
    const big = files.find((f) => f.size > MAX_BYTES);
    if (big) return setError(`"${big.name}" exceeds the 10 MB limit.`);
    setBusy(true);
    try {
      await onUpload(files);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div className="space-y-2">
      <label className="block text-sm font-medium">
        Upload documents
        <input
          ref={input}
          type="file"
          multiple
          accept=".pdf,.docx,.txt,.md,.markdown"
          disabled={busy}
          onChange={(e) => void onChange(e.target.files)}
          className="mt-1 block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-indigo-600 file:px-3 file:py-1.5 file:text-white"
        />
      </label>
      <p className="text-xs text-slate-500">PDF, DOCX, TXT, Markdown · up to 10 files · 10 MB each</p>
      {busy && <p className="text-sm text-slate-500">Uploading…</p>}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
