/**
 * Dev seed — a demo user with a note, a task, a memory, and a chat.
 * Run: pnpm --filter @mindos/database db:seed
 *
 * NOTE: authentication is disabled — the API upserts this same user by email at
 * boot (apps/api/src/auth/local-user.ts) and runs every request as it, so the
 * seed is only needed for the sample content.
 */
import { PrismaClient } from '../generated/client';

const prisma = new PrismaClient();

async function main() {
  const email = 'demo@mindos.dev';

  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      email,
      name: 'Demo User',
      emailVerified: true,
      settings: { create: {} },
    },
  });

  await prisma.note.create({
    data: {
      userId: user.id,
      title: 'Welcome to MindOS',
      content:
        'This is your second brain. Capture notes, upload files, chat with your knowledge, and let agents work for you.',
      tags: ['welcome', 'getting-started'],
      isPinned: true,
    },
  });

  await prisma.task.create({
    data: {
      userId: user.id,
      title: 'Explore the command palette (Cmd/Ctrl+K)',
      priority: 'HIGH',
    },
  });

  await prisma.memory.create({
    data: {
      userId: user.id,
      content: 'The user prefers concise, well-structured answers.',
      kind: 'PROCEDURAL',
      importance: 0.8,
    },
  });

  console.log(`Seeded demo user: ${user.email} (${user.id})`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
