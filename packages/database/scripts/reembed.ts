/**
 * Re-embed every vectorised row through the AI service.
 *
 * Run once after `20260728120000_gemini_embeddings_768`, which drops all
 * vectors because Gemini and OpenAI embeddings are not comparable.
 *
 *     pnpm --filter @mindos/database reembed
 *     pnpm --filter @mindos/database reembed -- --owner MEMORY --dry-run
 *
 * Goes through the AI service's /ingest endpoint rather than embedding here,
 * so chunking, the task type, the dimensionality and the write path are the
 * same ones production uses. A bespoke backfill that embeds slightly
 * differently from the live path is how a corpus ends up subtly unsearchable.
 *
 * Free-tier aware: the AI service rate-limits internally, so this is
 * deliberately serial. A parallel backfill would spend the day's quota in
 * minutes and starve live traffic. Expect it to take a while on a large
 * corpus; it is resumable, so interrupting it is safe.
 */
import { prisma } from '../src';

type OwnerType = 'NOTE' | 'FILE' | 'MEMORY';

const OWNER_TYPES: OwnerType[] = ['NOTE', 'FILE', 'MEMORY'];

interface Options {
  owners: OwnerType[];
  dryRun: boolean;
  aiUrl: string;
  token: string;
}

function parseArgs(): Options {
  const argv = process.argv.slice(2);
  const owner = valueOf(argv, '--owner');

  return {
    owners: owner ? [owner.toUpperCase() as OwnerType] : OWNER_TYPES,
    dryRun: argv.includes('--dry-run'),
    aiUrl: process.env.AI_SERVICE_URL ?? 'http://localhost:8000',
    token: process.env.INTERNAL_SERVICE_TOKEN ?? '',
  };
}

function valueOf(argv: string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  return index >= 0 ? argv[index + 1] : undefined;
}

interface Row {
  userId: string;
  ownerId: string;
  text: string;
}

/**
 * Rows to embed, per owner type.
 *
 * Empty content is skipped rather than sent: the AI service would store zero
 * chunks, but it would still spend a request against the quota to learn that.
 */
async function load(owner: OwnerType): Promise<Row[]> {
  if (owner === 'NOTE') {
    const notes = await prisma.note.findMany({
      where: { isArchived: false },
      select: { id: true, userId: true, title: true, content: true },
    });
    return notes
      .map((n) => ({
        userId: n.userId,
        ownerId: n.id,
        text: [n.title, n.content].filter(Boolean).join('\n\n').trim(),
      }))
      .filter((r) => r.text.length > 0);
  }

  if (owner === 'MEMORY') {
    const memories = await prisma.memory.findMany({
      // Superseded memories are never retrieved, so embedding them would spend
      // quota on rows that can only ever be dead weight in the index.
      where: { supersededById: null },
      select: { id: true, userId: true, content: true },
    });
    return memories
      .map((m) => ({ userId: m.userId, ownerId: m.id, text: m.content.trim() }))
      .filter((r) => r.text.length > 0);
  }

  const files = await prisma.fileAsset.findMany({
    where: { extractedText: { not: null } },
    select: { id: true, userId: true, extractedText: true },
  });
  return files
    .map((f) => ({
      userId: f.userId,
      ownerId: f.id,
      text: (f.extractedText ?? '').trim(),
    }))
    .filter((r) => r.text.length > 0);
}

async function ingest(
  opts: Options,
  owner: OwnerType,
  row: Row,
): Promise<number> {
  const res = await fetch(`${opts.aiUrl}/ingest`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-internal-token': opts.token,
    },
    body: JSON.stringify({
      userId: row.userId,
      ownerType: owner,
      ownerId: row.ownerId,
      text: row.text,
    }),
  });

  if (!res.ok) {
    throw new Error(`ingest ${owner}:${row.ownerId} → ${res.status} ${await res.text()}`);
  }
  const body = (await res.json()) as { chunks: number };
  return body.chunks;
}

async function main(): Promise<void> {
  const opts = parseArgs();

  if (!opts.token && !opts.dryRun) {
    throw new Error(
      'INTERNAL_SERVICE_TOKEN is required — the AI service rejects unauthenticated ingest',
    );
  }

  let totalRows = 0;
  let totalChunks = 0;
  let failed = 0;

  for (const owner of opts.owners) {
    const rows = await load(owner);
    console.log(`${owner}: ${rows.length} row(s) to embed`);
    if (opts.dryRun) {
      totalRows += rows.length;
      continue;
    }

    for (const [index, row] of rows.entries()) {
      try {
        const chunks = await ingest(opts, owner, row);
        totalChunks += chunks;
        totalRows++;
      } catch (err) {
        // One bad row must not abandon the corpus. `/ingest` clears and
        // rewrites per owner, so a re-run repairs anything skipped here.
        failed++;
        console.error(`  ! ${owner}:${row.ownerId} — ${String(err)}`);
      }

      if ((index + 1) % 25 === 0) {
        console.log(`  ${owner}: ${index + 1}/${rows.length}`);
      }
    }
  }

  console.log(
    opts.dryRun
      ? `dry run — would embed ${totalRows} row(s)`
      : `embedded ${totalRows} row(s) into ${totalChunks} chunk(s), ${failed} failed`,
  );

  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((err: unknown) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
