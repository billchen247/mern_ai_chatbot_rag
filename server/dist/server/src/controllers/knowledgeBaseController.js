import { z } from 'zod';
import { oid } from '../utils/errors';
const createSchema = z.object({ name: z.string().trim().min(1).max(120), description: z.string().max(500).optional() });
const updateSchema = z
    .object({ name: z.string().trim().min(1).max(120).optional(), description: z.string().max(500).optional() })
    .refine((v) => v.name !== undefined || v.description !== undefined, { message: 'Nothing to update' });
export function knowledgeBaseController(kbs, docs) {
    const kbId = (req) => oid(req.params.kbId, 'Knowledge base');
    return {
        async list(req, res) {
            res.json({ items: await kbs.list(req.userId) });
        },
        async create(req, res) {
            const b = createSchema.parse(req.body);
            res.status(201).json({ knowledgeBase: await kbs.create(req.userId, b.name, b.description) });
        },
        async get(req, res) {
            res.json({ knowledgeBase: await kbs.get(req.userId, kbId(req)) });
        },
        async update(req, res) {
            res.json({ knowledgeBase: await kbs.update(req.userId, kbId(req), updateSchema.parse(req.body)) });
        },
        async remove(req, res) {
            await kbs.remove(req.userId, kbId(req));
            res.status(204).end();
        },
        async listDocuments(req, res) {
            res.json({ items: await kbs.listDocuments(req.userId, kbId(req)) });
        },
        async upload(req, res) {
            const files = req.files ?? [];
            const uploaded = files.map((f) => ({
                // multer decodes filenames as latin1; recover UTF-8 names
                originalname: Buffer.from(f.originalname, 'latin1').toString('utf8'),
                mimetype: f.mimetype,
                size: f.size,
                buffer: f.buffer,
            }));
            const documents = await docs.upload(req.userId, kbId(req), uploaded);
            res.status(202).json({ documents });
        },
        async removeDocument(req, res) {
            await kbs.removeDocument(req.userId, kbId(req), oid(req.params.docId, 'Document'));
            res.status(204).end();
        },
    };
}
