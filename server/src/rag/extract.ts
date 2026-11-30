import mammoth from 'mammoth';
import { AppError } from '../utils/errors';
import type { PageText } from './chunker';

export const ALLOWED_EXTENSIONS = ['.pdf', '.docx', '.txt', '.md', '.markdown'] as const;

export function extensionOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i).toLowerCase();
}

/** Validate type by extension and (for binary formats) magic bytes. */
export function assertSupportedFile(name: string, buf: Buffer): void {
  const ext = extensionOf(name);
  if (!(ALLOWED_EXTENSIONS as readonly string[]).includes(ext)) {
    throw new AppError(415, 'UNSUPPORTED_FILE_TYPE', `Unsupported file type "${ext || name}". Allowed: PDF, DOCX, TXT, Markdown.`);
  }
  if (buf.length === 0) throw new AppError(400, 'EMPTY_FILE', `File "${name}" is empty`);
  if (ext === '.pdf' && !buf.subarray(0, 1024).toString('latin1').includes('%PDF-')) {
    throw new AppError(415, 'UNSUPPORTED_FILE_TYPE', `File "${name}" is not a valid PDF`);
  }
  if (ext === '.docx' && !(buf[0] === 0x50 && buf[1] === 0x4b)) {
    throw new AppError(415, 'UNSUPPORTED_FILE_TYPE', `File "${name}" is not a valid DOCX`);
  }
}

async function extractPdf(buf: Buffer): Promise<PageText[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({
    data: new Uint8Array(buf),
    useSystemFonts: true,
    disableFontFace: true,
    verbosity: 0,
  });
  const doc = await task.promise;
  const pages: PageText[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let text = '';
      for (const item of content.items as any[]) {
        if (typeof item.str !== 'string') continue;
        text += item.str + (item.hasEOL ? '\n' : ' ');
      }
      pages.push({ page: n, text });
    }
  } finally {
    await task.destroy();
  }
  return pages;
}

/** Extract page-aware text (page is null for formats without pages). */
export async function extractText(name: string, buf: Buffer): Promise<PageText[]> {
  const ext = extensionOf(name);
  if (ext === '.pdf') return extractPdf(buf);
  if (ext === '.docx') {
    const { value } = await mammoth.extractRawText({ buffer: buf });
    return [{ page: null, text: value }];
  }
  return [{ page: null, text: buf.toString('utf8') }];
}
