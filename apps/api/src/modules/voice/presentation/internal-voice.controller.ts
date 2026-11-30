import {
  Body,
  Controller,
  HttpCode,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { WS_EVENTS } from '@mindos/shared';
import { InternalTokenGuard } from '../../../core/guards/internal-token.guard';
import { ZodValidationPipe } from '../../../core/pipes/zod-validation.pipe';
import { voiceFirstAudio } from '../../../core/telemetry/metrics';
import { TurnRuntimeService } from '../../agent/application/turn-runtime.service';
import { VoiceSessionService } from '../application/voice-session.service';
import { VoiceGateway } from './voice.gateway';

const runTurnSchema = z.object({
  sessionId: z.string().uuid(),
  agentSessionId: z.string().uuid(),
  agentId: z.string().uuid(),
  transcript: z.string().trim().min(1).max(8_000),
  sttConfidence: z.number().min(0).max(1).optional(),
  sttDurationMs: z.number().int().nonnegative().optional(),
});

const interruptSchema = z.object({
  /** Audio the user actually heard, measured from playback position. */
  spokenMs: z.number().int().nonnegative(),
});

const emitSchema = z.object({
  event: z.string().min(1),
  payload: z.record(z.unknown()),
});

/**
 * Internal API for the `apps/voice` worker.
 *
 * This is the seam that keeps the media plane free of business logic: the
 * worker converts audio to text, asks here what to say, and converts the
 * answer back to audio. It has no database credentials and never executes a
 * tool itself.
 */
@Controller('internal/voice')
@UseGuards(InternalTokenGuard)
export class InternalVoiceController {
  constructor(
    private readonly runtime: TurnRuntimeService,
    private readonly sessions: VoiceSessionService,
    private readonly gateway: VoiceGateway,
  ) {}

  /**
   * Run a turn, streaming tokens back as SSE so they reach TTS as the model
   * produces them rather than after the full generation.
   */
  @Post('turns')
  async runTurn(
    @Body(new ZodValidationPipe(runTurnSchema))
    dto: z.infer<typeof runTurnSchema>,
    @Res() res: Response,
  ): Promise<void> {
    const userId = await this.gateway.userIdForSession(dto.sessionId);

    res.setHeader('content-type', 'text/event-stream');
    res.setHeader('cache-control', 'no-cache, no-transform');
    res.setHeader('connection', 'keep-alive');
    res.flushHeaders();

    const send = (event: string, data: unknown): void => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const result = await this.runtime.run(
        {
          userId,
          sessionId: dto.agentSessionId,
          agentId: dto.agentId,
          input: dto.transcript,
          inputSource: 'VOICE',
          modality: 'voice',
        },
        {
          onState: (state) => {
            send('state', { state });
            this.gateway.emitToSession(dto.sessionId, WS_EVENTS.AGENT_THINKING, {
              state,
            });
          },
          onToken: (token) => send('token', { text: token }),
          onToolStarted: (name, label) => {
            send('tool_started', { name, label });
            this.gateway.emitToSession(dto.sessionId, WS_EVENTS.TOOL_STARTED, {
              name,
              label,
            });
          },
          onToolCompleted: (name, ok, durationMs) => {
            send('tool_completed', { name, ok, durationMs });
            this.gateway.emitToSession(dto.sessionId, WS_EVENTS.TOOL_COMPLETED, {
              name,
              ok,
              durationMs,
            });
          },
        },
      );

      send('turn_completed', {
        turnId: result.turnId,
        status: result.status,
        toolCalls: result.toolCalls,
      });
    } catch (err) {
      // The worker needs *something* to say. A stream that just stops leaves
      // the user in silence, which is the worst possible failure in voice.
      send('error', {
        message: err instanceof Error ? err.message : 'turn failed',
      });
    } finally {
      res.end();
    }
  }

  /**
   * Barge-in.
   *
   * `spokenMs` must come from the publishing track's playback position, not
   * synthesis progress — audio already in the jitter buffer still plays, and
   * that difference is exactly the text the model would otherwise wrongly
   * believe was delivered.
   */
  @Post('turns/:turnId/interrupt')
  @HttpCode(204)
  async interrupt(
    @Param('turnId') turnId: string,
    @Body(new ZodValidationPipe(interruptSchema))
    dto: z.infer<typeof interruptSchema>,
  ): Promise<void> {
    await this.runtime.interrupt(turnId, dto.spokenMs);
  }

  /** Report first-audio latency — the number users actually feel. */
  @Post('sessions/:sessionId/first-audio')
  @HttpCode(204)
  recordFirstAudio(
    @Param('sessionId') _sessionId: string,
    @Body() body: { ms: number },
  ): void {
    if (typeof body?.ms === 'number') voiceFirstAudio.observe(body.ms);
  }

  @Post('sessions/:sessionId/connected')
  @HttpCode(204)
  async connected(@Param('sessionId') sessionId: string): Promise<void> {
    const userId = await this.gateway.userIdForSession(sessionId);
    await this.sessions.markConnected(sessionId, userId);
  }

  /**
   * Worker → UI fan-out.
   *
   * The worker never touches Redis or Socket.IO directly, so the WebSocket
   * contract has exactly one implementation.
   */
  @Post('sessions/:sessionId/events')
  @HttpCode(204)
  emit(
    @Param('sessionId') sessionId: string,
    @Body(new ZodValidationPipe(emitSchema))
    dto: z.infer<typeof emitSchema>,
  ): void {
    this.gateway.emitToSession(sessionId, dto.event, dto.payload);
  }
}
