import { Types } from 'mongoose';
import type { DocumentDto } from '../../../shared/contracts';
import type { ProviderRegistry } from '../ai/registry';
import { DocumentChunk, DocumentModel } from '../models';
import { chunkPages, normalizeText } from '../rag/chunker';
import { assertKbCompatible, embedBatched } from '../rag/embedding';
import { assertSupportedFile, extractText } from '../rag/extract';
import { AppError, logger } from '../utils/errors';
import { toDocumentDto } from './dto';
import type { KnowledgeBaseService } from './knowledgeBaseService';

export interface UploadedFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export const RECOVERY_MESSAGE = 'Processing was interrupted by a server restart. Please re-upload this document.';

/** In-process async document processing (no external queue). Jobs run sequentially. */
export class DocumentService {
  private tail: Promise<void> = Promise.resolve();

  constructor(
    private registry: ProviderRegistry,
    private kbs: KnowledgeBaseService,
  ) {}

  /** On startup: documents left pending/processing by a previous process can never finish. */
  async recoverInterrupted(): Promise<number> {
    const r = await DocumentModel.updateMany(
      { status: { $in: ['pending', 'processing'] } },
      { status: 'failed', error: RECOVERY_MESSAGE },
    );
    return r.modifiedCount;
  }

  /** Resolves when all queued processing has finished (used by tests). */
  idle(): Promise<void> {
    return this.tail;
  }

  async upload(userId: string, kbId: Types.ObjectId, files: UploadedFile[]): Promise<DocumentDto[]> {
    const kb = await this.kbs.getOwned(userId, kbId);
    if (files.length === 0) throw new AppError(400, 'NO_FILES', 'No files were uploaded (use multipart field "files")');
    for (const f of files) assertSupportedFile(f.originalname, f.buffer);
    const embedder = this.registry.getEmbeddingModel();
    assertKbCompatible(kb.embedding, embedder);

    const docs = await DocumentModel.insertMany(
      files.map((f) => ({ userId, knowledgeBaseId: kbId, name: f.originalname, mimeType: f.mimetype, size: f.size, status: 'pending' })),
    );
    docs.forEach((doc: any, i) => {
      const buffer = files[i].buffer; // held in memory only; dropped when job completes
      this.tail = this.tail.then(() => this.process(doc._id, userId, kbId, doc.name, buffer)).catch(() => undefined);
    });
    return docs.map(toDocumentDto);
  }

  private async process(docId: Types.ObjectId, userId: string, kbId: Types.ObjectId, name: string, buffer: Buffer) {
    try {
      const claimed = await DocumentModel.findOneAndUpdate({ _id: docId, status: 'pending' }, { status: 'processing' });
      if (!claimed) return; // deleted meanwhile
      const pages = (await extractText(name, buffer)).map((p) => ({ ...p, text: normalizeText(p.text) }));
      const chunks = chunkPages(pages);
      if (chunks.length === 0) throw new AppError(422, 'NO_TEXT', 'No extractable text found in this document');
      const embedder = this.registry.getEmbeddingModel();
      const vectors = await embedBatched(embedder, chunks.map((c) => c.content));
      if (!(await DocumentModel.exists({ _id: docId }))) return; // deleted while processing
      await DocumentChunk.insertMany(
        chunks.map((c, index) => ({
          userId,
          knowledgeBaseId: kbId,
          documentId: docId,
          documentName: name,
          index,
          content: c.content,
          page: c.page,
          embedding: vectors[index],
          embeddingModel: embedder.modelId,
          embeddingDimensions: embedder.dimensions,
        })),
      );
      await DocumentModel.updateOne(
        { _id: docId },
        {
          status: 'completed',
          error: null,
          chunkCount: chunks.length,
          pageCount: pages.length,
          extractedText: pages.map((p) => p.text).join('\n\n'),
        },
      );
    } catch (err: any) {
      logger.warn('Document processing failed', { documentId: String(docId), error: err?.message });
      await DocumentChunk.deleteMany({ documentId: docId });
      const message = err instanceof AppError ? err.message : 'Failed to process this document';
      await DocumentModel.updateOne({ _id: docId }, { status: 'failed', error: message });
    }
  }
}
