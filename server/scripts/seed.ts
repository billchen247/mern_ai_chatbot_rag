// Seed demo data: a user, a knowledge base with sample documents, and a conversation.
// Usage: npm run seed [-- --reset]   (--reset deletes the demo user's data first)
// Refuses to run when NODE_ENV=production unless --force is passed.
import mongoose from 'mongoose';
import { createServices } from '../src/app';
import { ConfigError, loadConfig } from '../src/config/env';
import { Conversation, DocumentChunk, DocumentModel, KnowledgeBase, Message, RefreshSession, User } from '../src/models';

try {
  process.loadEnvFile(new URL('../../.env', import.meta.url).pathname);
} catch {
  /* rely on real environment */
}

const args = new Set(process.argv.slice(2));
const DEMO = {
  email: process.env.SEED_EMAIL ?? 'demo@example.com',
  password: process.env.SEED_PASSWORD ?? 'Password123!',
  name: 'Demo User',
};

const DOCS = [
  {
    name: 'company-handbook.md',
    text: `# Company Handbook\n\n## Working hours\nCore hours are 10:00 to 16:00 local time. Remote work is allowed up to three days per week.\n\n## Time off\nEmployees receive 25 days of paid vacation per year. Unused days roll over up to 5 days.\n\n## Expenses\nSubmit expense reports within 30 days. Meals while traveling are reimbursed up to 60 USD per day.\n`,
  },
  {
    name: 'product-faq.md',
    text: `# Product FAQ\n\n## How do I reset my password?\nUse the "Forgot password" link on the sign-in page. A reset email is valid for 1 hour.\n\n## Which file types can I upload?\nPDF, DOCX, TXT and Markdown files are supported.\n\n## How is my data stored?\nDocuments are chunked, embedded and stored per user. Only you can retrieve them.\n`,
  },
];

async function main() {
  const cfg = loadConfig();
  if (cfg.nodeEnv === 'production' && !args.has('--force')) {
    throw new ConfigError('Refusing to seed with NODE_ENV=production (pass --force to override)');
  }
  await mongoose.connect(cfg.mongodbUri);
  const services = createServices(cfg);

  let user = await User.findOne({ email: DEMO.email });
  if (user && args.has('--reset')) {
    const filter = { userId: user._id };
    await Promise.all([Message, Conversation, DocumentChunk, DocumentModel, KnowledgeBase, RefreshSession].map((m: any) => m.deleteMany(filter)));
    await User.deleteOne({ _id: user._id });
    user = null;
    console.log('Reset existing demo data');
  }
  if (user) {
    console.log(`Demo user ${DEMO.email} already exists; skipping (use --reset to recreate)`);
    return;
  }

  user = await services.auth.register(DEMO.email, DEMO.password, DEMO.name);
  const userId = String(user._id);

  const kb = await services.kbs.create(userId, 'Sample Knowledge Base', 'Seeded demo documents');
  await services.documents.upload(
    userId,
    new mongoose.Types.ObjectId(kb.id),
    DOCS.map((d) => ({ originalname: d.name, mimetype: 'text/markdown', size: Buffer.byteLength(d.text), buffer: Buffer.from(d.text) })),
  );
  await services.documents.idle(); // wait for chunking + embedding

  const convo = await services.conversations.create(userId, 'Welcome chat');
  await Message.create([
    { conversationId: convo.id, userId, role: 'user', content: 'Hello! What can you do?' },
    { conversationId: convo.id, userId, role: 'assistant', content: 'I can chat, and answer questions from your knowledge bases with citations.', status: 'complete' },
  ]);

  console.log(`Seeded: ${DEMO.email} / ${DEMO.password}, 1 knowledge base (${DOCS.length} docs), 1 conversation`);
}

try {
  await main();
} catch (err) {
  console.error('Seed failed:', (err as Error).message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
