import { Types } from 'mongoose';
import { Conversation, Message } from '../models';
import { notFound } from '../utils/errors';
import { decodeCursor, encodeCursor } from '../utils/pagination';
import { toConversationDto, toMessageDto } from './dto';
export class ConversationService {
    async list(userId, limit, cursor) {
        const filter = { userId };
        if (cursor) {
            const c = decodeCursor(cursor);
            const t = new Date(c.t);
            const id = new Types.ObjectId(c.id);
            filter.$or = [{ updatedAt: { $lt: t } }, { updatedAt: t, _id: { $lt: id } }];
        }
        const rows = await Conversation.find(filter).sort({ updatedAt: -1, _id: -1 }).limit(limit + 1).lean();
        const items = rows.slice(0, limit);
        const last = items[items.length - 1];
        return {
            items: items.map(toConversationDto),
            nextCursor: rows.length > limit ? encodeCursor({ t: last.updatedAt.toISOString(), id: String(last._id) }) : null,
        };
    }
    async create(userId, title) {
        const c = await Conversation.create({ userId, ...(title ? { title } : {}) });
        return toConversationDto(c);
    }
    async getOwned(userId, id) {
        const c = await Conversation.findOne({ _id: id, userId }).lean();
        if (!c)
            throw notFound('Conversation');
        return c;
    }
    async get(userId, id) {
        return toConversationDto(await this.getOwned(userId, id));
    }
    async rename(userId, id, title) {
        const c = await Conversation.findOneAndUpdate({ _id: id, userId }, { title }, { returnDocument: 'after' }).lean();
        if (!c)
            throw notFound('Conversation');
        return toConversationDto(c);
    }
    async remove(userId, id) {
        const c = await Conversation.findOneAndDelete({ _id: id, userId });
        if (!c)
            throw notFound('Conversation');
        await Message.deleteMany({ conversationId: id, userId });
    }
    /** Newest page first; items within a page are ascending. nextCursor points at older messages. */
    async messages(userId, id, limit, cursor) {
        await this.getOwned(userId, id);
        const filter = { conversationId: id, userId };
        if (cursor)
            filter._id = { $lt: new Types.ObjectId(decodeCursor(cursor).id) };
        const rows = await Message.find(filter).sort({ _id: -1 }).limit(limit + 1).lean();
        const page = rows.slice(0, limit);
        const oldest = page[page.length - 1];
        return {
            items: page.reverse().map(toMessageDto),
            nextCursor: rows.length > limit ? encodeCursor({ id: String(oldest._id) }) : null,
        };
    }
}
