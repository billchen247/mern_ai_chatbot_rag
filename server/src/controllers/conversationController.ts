import type { Request, Response } from 'express';
import { z } from 'zod';
import type { ChatService } from '../services/chatService';
import type { ConversationService } from '../services/conversationService';
import { oid } from '../utils/errors';
import { pageQuery } from '../utils/pagination';

const createSchema = z.object({ title: z.string().trim().min(1).max(200).optional() });
const renameSchema = z.object({ title: z.string().trim().min(1).max(200) });

export function conversationController(conversations: ConversationService, chat: ChatService) {
  const id = (req: Request) => oid(req.params.conversationId, 'Conversation');
  return {
    async list(req: Request, res: Response) {
      const q = pageQuery.parse(req.query);
      res.json(await conversations.list(req.userId!, q.limit, q.cursor));
    },
    async create(req: Request, res: Response) {
      const body = createSchema.parse(req.body ?? {});
      res.status(201).json({ conversation: await conversations.create(req.userId!, body.title) });
    },
    async get(req: Request, res: Response) {
      res.json({ conversation: await conversations.get(req.userId!, id(req)) });
    },
    async rename(req: Request, res: Response) {
      const { title } = renameSchema.parse(req.body);
      res.json({ conversation: await conversations.rename(req.userId!, id(req), title) });
    },
    async remove(req: Request, res: Response) {
      await conversations.remove(req.userId!, id(req));
      res.status(204).end();
    },
    async messages(req: Request, res: Response) {
      const q = pageQuery.parse(req.query);
      res.json(await conversations.messages(req.userId!, id(req), q.limit, q.cursor));
    },

    /** POST /conversations/:id/messages — SSE stream (delta | done | error). */
    async send(req: Request, res: Response) {
      const prepared = await chat.prepare(req.userId!, id(req), req.body); // JSON errors before streaming starts

      res.status(200).set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.flushHeaders();

      const controller = new AbortController();
      res.on('close', () => {
        if (!res.writableFinished) controller.abort();
      });
      await chat.run(
        prepared,
        (e) => {
          if (!controller.signal.aborted) res.write(`event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`);
        },
        controller.signal,
      );
      res.end();
    },
  };
}
