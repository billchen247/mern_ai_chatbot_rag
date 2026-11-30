import mongoose, { Schema } from 'mongoose';

const { model, models } = mongoose;
const oidRef = (ref: string, extra: object = {}) => ({ type: Schema.Types.ObjectId, ref, ...extra });

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    passwordHash: { type: String, required: true },
  },
  { timestamps: true },
);

const refreshSessionSchema = new Schema(
  {
    userId: oidRef('User', { required: true, index: true }),
    familyId: { type: String, required: true, index: true },
    jti: { type: String, required: true, unique: true },
    tokenHash: { type: String, required: true },
    expiresAt: { type: Date, required: true, expires: 0 },
    usedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

const conversationSchema = new Schema(
  {
    userId: oidRef('User', { required: true }),
    title: { type: String, required: true, default: 'New conversation', maxlength: 200 },
  },
  { timestamps: true },
);
conversationSchema.index({ userId: 1, updatedAt: -1, _id: -1 });

const sourceSchema = new Schema(
  {
    sourceId: String,
    documentId: String,
    documentName: String,
    chunkId: String,
    page: { type: Number, default: null },
    content: String,
    score: Number,
  },
  { _id: false },
);

const messageSchema = new Schema(
  {
    conversationId: oidRef('Conversation', { required: true }),
    userId: oidRef('User', { required: true }),
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, default: '' },
    status: { type: String, enum: ['streaming', 'complete', 'partial', 'error'], default: 'complete' },
    // Per-message request metadata (not reliant on mutable conversation settings)
    mode: { type: String, enum: ['general', 'knowledge'], default: 'general' },
    knowledgeBaseId: { type: Schema.Types.ObjectId, default: null },
    providerId: { type: String, default: null },
    modelId: { type: String, default: null },
    sources: { type: [sourceSchema], default: [] },
    errorCode: { type: String, default: null },
  },
  { timestamps: true },
);
messageSchema.index({ conversationId: 1, _id: -1 });
messageSchema.index({ userId: 1 });

const knowledgeBaseSchema = new Schema(
  {
    userId: oidRef('User', { required: true }),
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: '', maxlength: 500 },
    embedding: {
      provider: { type: String, required: true },
      model: { type: String, required: true },
      dimensions: { type: Number, required: true },
    },
  },
  { timestamps: true },
);
knowledgeBaseSchema.index({ userId: 1, createdAt: -1 });

const documentSchema = new Schema(
  {
    userId: oidRef('User', { required: true }),
    knowledgeBaseId: oidRef('KnowledgeBase', { required: true }),
    name: { type: String, required: true },
    mimeType: { type: String, default: '' },
    size: { type: Number, default: 0 },
    status: { type: String, enum: ['pending', 'processing', 'completed', 'failed'], default: 'pending' },
    error: { type: String, default: null },
    extractedText: { type: String, default: '', select: false },
    chunkCount: { type: Number, default: 0 },
    pageCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);
documentSchema.index({ knowledgeBaseId: 1, createdAt: -1 });
documentSchema.index({ userId: 1, status: 1 });

const chunkSchema = new Schema(
  {
    userId: oidRef('User', { required: true }),
    knowledgeBaseId: oidRef('KnowledgeBase', { required: true }),
    documentId: oidRef('Document', { required: true }),
    documentName: { type: String, required: true },
    index: { type: Number, required: true },
    content: { type: String, required: true },
    page: { type: Number, default: null },
    embedding: { type: [Number], required: true, select: false },
    embeddingModel: { type: String, required: true },
    embeddingDimensions: { type: Number, required: true },
  },
  { timestamps: true },
);
chunkSchema.index({ knowledgeBaseId: 1, userId: 1 });
chunkSchema.index({ documentId: 1 });

export const User = models.User ?? model('User', userSchema);
export const RefreshSession = models.RefreshSession ?? model('RefreshSession', refreshSessionSchema);
export const Conversation = models.Conversation ?? model('Conversation', conversationSchema);
export const Message = models.Message ?? model('Message', messageSchema);
export const KnowledgeBase = models.KnowledgeBase ?? model('KnowledgeBase', knowledgeBaseSchema);
export const DocumentModel = models.Document ?? model('Document', documentSchema);
export const DocumentChunk = models.DocumentChunk ?? model('DocumentChunk', chunkSchema);
