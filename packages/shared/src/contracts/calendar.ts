import { z } from 'zod';

export const createEventSchema = z
  .object({
    title: z.string().min(1).max(200),
    description: z.string().max(10_000).optional(),
    location: z.string().max(200).optional(),
    startAt: z.string().datetime(),
    endAt: z.string().datetime(),
    allDay: z.boolean().default(false),
    color: z.string().max(20).optional(),
  })
  .refine((v) => new Date(v.endAt) >= new Date(v.startAt), {
    message: 'endAt must be on or after startAt',
    path: ['endAt'],
  });
export type CreateEventInput = z.infer<typeof createEventSchema>;

export interface CalendarEventDTO {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  startAt: string;
  endAt: string;
  allDay: boolean;
  color: string | null;
  createdAt: string;
  updatedAt: string;
}
