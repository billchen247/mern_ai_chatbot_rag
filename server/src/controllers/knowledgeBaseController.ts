import type { Request, Response } from 'express';
import { z } from 'zod';
import type { DocumentService } from '../services/documentService';
import type { KnowledgeBaseService } from '../services/knowledgeBaseService';
import { oid } from '../utils/errors';

const createSchema = z.object({ name: z.string().trim().min(1).max(120), description: z.string().max(500).optional() });
const updateSchema = z
  .object({ name: z.string().trim().min(1).max(120).optional(), description: z.string().max(500).optional() })
  .refine((v) => v.name !== undefined || v.description !== undefined, { message: 'Nothing to update' });

export function knowledgeBaseController(kbs: KnowledgeBaseService, docs: DocumentService) {
  const kbId = (req: Request) => oid(req.params.kbId, 'Knowledge base');
  return {
    async list(req: Request, res: Response) {
      res.json({ items: await kbs.list(req.userId!) });
    },
    async create(req: Request, res: Response) {
      const b = createSchema.parse(req.body);
      res.status(201).json({ knowledgeBase: await kbs.create(req.userId!, b.name, b.description) });
    },
    async get(req: Request, res: Response) {
      res.json({ knowledgeBase: await kbs.get(req.userId!, kbId(req)) });
    },
    async update(req: Request, res: Response) {
      res.json({ knowledgeBase: await kbs.update(req.userId!, kbId(req), updateSchema.parse(req.body)) });
    },
    async remove(req: Request, res: Response) {
      await kbs.remove(req.userId!, kbId(req));
      res.status(204).end();
    },
    async listDocuments(req: Request, res: Response) {
      res.json({ items: await kbs.listDocuments(req.userId!, kbId(req)) });
    },
    async upload(req: Request, res: Response) {
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      const uploaded = files.map((f) => ({
        // multer decodes filenames as latin1; recover UTF-8 names
        originalname: Buffer.from(f.originalname, 'latin1').toString('utf8'),
        mimetype: f.mimetype,
        size: f.size,
        buffer: f.buffer,
      }));
      const documents = await docs.upload(req.userId!, kbId(req), uploaded);
      res.status(202).json({ documents });
    },
    async removeDocument(req: Request, res: Response) {
      await kbs.removeDocument(req.userId!, kbId(req), oid(req.params.docId, 'Document'));
      res.status(204).end();
    },
  };
}
