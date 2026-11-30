import { z } from 'zod';

export const fileKind = z.enum(['PDF', 'IMAGE', 'AUDIO', 'OTHER']);
export type FileKind = z.infer<typeof fileKind>;

export const ingestStatus = z.enum(['PENDING', 'PROCESSING', 'READY', 'FAILED']);
export type IngestStatus = z.infer<typeof ingestStatus>;

export const ACCEPTED_MIME_TYPES: Record<string, FileKind> = {
  'application/pdf': 'PDF',
  'image/png': 'IMAGE',
  'image/jpeg': 'IMAGE',
  'image/webp': 'IMAGE',
  'audio/mpeg': 'AUDIO',
  'audio/wav': 'AUDIO',
  'audio/webm': 'AUDIO',
  'audio/mp4': 'AUDIO',
};

export const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

export interface FileDTO {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  kind: FileKind;
  status: IngestStatus;
  createdAt: string;
}
