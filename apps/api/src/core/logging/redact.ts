/**
 * pino redaction paths.
 *
 * This must be right *before* the first line of user content is written,
 * because retrofitting it means purging a log aggregator rather than editing a
 * config file.
 *
 * MindOS holds a concentrated, high-sensitivity dataset — notes, files,
 * calendar, chat and voice transcripts. Two categories are redacted:
 *
 *   1. Credentials — tokens, keys, cookies, encrypted payloads.
 *   2. User content — message bodies, transcripts, tool arguments and
 *      retrieved chunks. Logging *about* content (ids, lengths, counts) is
 *      fine; logging the content itself is not.
 *
 * Redaction is the second line of defence. The first is not writing it: see
 * docs/architecture/11-standards.md#logging.
 */
export const LOG_REDACT_PATHS: string[] = [
  // ── Credentials ──────────────────────────────────────────────────────────
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-internal-token"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.apiKey',
  '*.secret',
  '*.ciphertext',
  'headers.authorization',

  // ── User content ─────────────────────────────────────────────────────────
  'req.body.content',
  'req.body.transcript',
  'req.body.arguments',
  'req.body.query',
  'req.body.messages',
  '*.transcript',
  '*.utterance',
  // Tool arguments routinely carry names, emails and free text.
  '*.arguments',
  // Retrieved RAG chunks are verbatim document text.
  '*.chunks',
  '*.hits',
];
