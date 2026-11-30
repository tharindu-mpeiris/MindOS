import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { ZodValidationPipe } from '../../../core/pipes/zod-validation.pipe';
import {
  VoiceSessionService,
  type VoiceSessionResponse,
} from '../application/voice-session.service';

export const startVoiceSessionSchema = z.object({
  agentId: z.string().uuid().optional(),
  locale: z.string().min(2).max(10).default('en-US'),
  // Recording is the highest-sensitivity data in the system: opt-in only,
  // and the UI must indicate it for the whole session.
  recordingEnabled: z.boolean().default(false),
});

@Controller('voice/sessions')
export class VoiceController {
  constructor(private readonly sessions: VoiceSessionService) {}

  @Post()
  async create(
    @CurrentUser('id') userId: string,
    @Body(new ZodValidationPipe(startVoiceSessionSchema))
    dto: z.infer<typeof startVoiceSessionSchema>,
  ): Promise<VoiceSessionResponse> {
    return this.sessions.start({ userId, ...dto });
  }

  /** Client refreshes before the 15-minute token expiry, mid-call. */
  @Post(':id/token')
  async refresh(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
  ): Promise<{ token: string; url: string; expiresAt: string }> {
    return this.sessions.refreshToken(id, userId);
  }

  @Get(':id')
  async show(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.sessions.get(id, userId);
  }

  @Delete(':id')
  @HttpCode(204)
  async destroy(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
  ): Promise<void> {
    await this.sessions.end(id, userId, 'user_ended');
  }
}
