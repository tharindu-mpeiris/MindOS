import { VoiceSessionService } from './voice-session.service';
import {
  ConcurrentVoiceSessionError,
  VoiceSessionNotFoundError,
} from '../domain/voice-session';
import {
  ActiveSessionConflict,
  type CreateSessionInput,
  type CreatedSession,
  type VoiceSessionRecord,
  type VoiceSessionRepositoryPort,
} from './ports/voice-session.repository.port';
import type {
  RealtimeTransportPort,
  RoomGrant,
} from './ports/realtime-transport.port';

class FakeRepository implements VoiceSessionRepositoryPort {
  rows = new Map<string, VoiceSessionRecord>();
  deletedAgentSessions: string[] = [];
  conflictOnCreate = false;
  private seq = 0;

  async create(input: CreateSessionInput): Promise<CreatedSession> {
    if (this.conflictOnCreate) throw new ActiveSessionConflict('vs_existing');
    const id = `vs_${++this.seq}`;
    this.rows.set(id, {
      id,
      userId: input.userId,
      agentSessionId: `as_${this.seq}`,
      roomName: `pending-as_${this.seq}`,
      status: 'PROVISIONING',
      locale: input.locale,
      turnCount: 0,
      interruptionCount: 0,
      recordingEnabled: input.recordingEnabled,
      startedAt: new Date(),
      connectedAt: null,
      endedAt: null,
    });
    return { voiceSessionId: id, agentSessionId: `as_${this.seq}` };
  }

  async markFailed(id: string): Promise<void> {
    const row = this.rows.get(id);
    if (row) row.status = 'FAILED';
  }

  async attachRoom(id: string, roomName: string): Promise<void> {
    const row = this.rows.get(id);
    if (row) {
      row.roomName = roomName;
      row.status = 'CONNECTING';
    }
  }

  async markConnected(id: string): Promise<void> {
    const row = this.rows.get(id);
    if (row) row.status = 'ACTIVE';
  }

  async findById(id: string, userId: string): Promise<VoiceSessionRecord | null> {
    const row = this.rows.get(id);
    return row && row.userId === userId ? row : null;
  }

  async findActiveId(): Promise<string | null> {
    return 'vs_existing';
  }

  async end(id: string): Promise<void> {
    const row = this.rows.get(id);
    if (row) row.status = 'ENDED';
  }

  async incrementInterruptions(id: string): Promise<void> {
    const row = this.rows.get(id);
    if (row) row.interruptionCount++;
  }

  async resolveDefaultAgentId(): Promise<string> {
    return 'agent_default';
  }

  async deleteAgentSession(id: string): Promise<void> {
    this.deletedAgentSessions.push(id);
  }
}

class FakeTransport implements RealtimeTransportPort {
  closed: string[] = [];
  private failure: Error | null = null;

  failNext(err: Error): void {
    this.failure = err;
  }

  isConfigured(): boolean {
    return true;
  }

  async createRoom(sessionId: string): Promise<RoomGrant> {
    if (this.failure) {
      const err = this.failure;
      this.failure = null;
      throw err;
    }
    return this.grant(`mindos-${sessionId}`);
  }

  async refreshToken(roomName: string): Promise<RoomGrant> {
    return this.grant(roomName);
  }

  async closeRoom(roomName: string): Promise<void> {
    this.closed.push(roomName);
  }

  private grant(roomName: string): RoomGrant {
    return {
      roomName,
      token: 'test-token',
      url: 'wss://test.livekit',
      expiresAt: new Date(Date.now() + 900_000),
    };
  }
}

describe('VoiceSessionService', () => {
  let repo: FakeRepository;
  let transport: FakeTransport;
  let service: VoiceSessionService;

  beforeEach(() => {
    repo = new FakeRepository();
    transport = new FakeTransport();
    service = new VoiceSessionService(repo, transport);
  });

  it('starts a session and returns room credentials', async () => {
    const result = await service.start({ userId: 'u1' });

    expect(result.sessionId).toBe('vs_1');
    expect(result.roomName).toBe('mindos-vs_1');
    expect(result.token).toBe('test-token');
    expect(repo.rows.get('vs_1')?.status).toBe('CONNECTING');
  });

  it('translates a repository conflict into a domain error', async () => {
    // The partial unique index is what actually closes the race; the service
    // just has to surface it as a 409 rather than a 500.
    repo.conflictOnCreate = true;

    await expect(service.start({ userId: 'u1' })).rejects.toThrow(
      ConcurrentVoiceSessionError,
    );
  });

  it('marks the session FAILED when room provisioning fails', async () => {
    // Compensation on partial failure — the case that gets skipped under
    // deadline and leaves rows that block every future call.
    transport.failNext(new Error('livekit unreachable'));

    await expect(service.start({ userId: 'u1' })).rejects.toThrow(
      'livekit unreachable',
    );

    expect(repo.rows.get('vs_1')?.status).toBe('FAILED');
  });

  it('leaves no session in a blocking state after a failed start', async () => {
    transport.failNext(new Error('down'));
    await expect(service.start({ userId: 'u1' })).rejects.toThrow();

    const blocking = [...repo.rows.values()].filter((r) =>
      ['PROVISIONING', 'CONNECTING', 'ACTIVE', 'RECONNECTING'].includes(r.status),
    );
    expect(blocking).toHaveLength(0);
  });

  it('resolves a default agent when none is supplied', async () => {
    const spy = jest.spyOn(repo, 'resolveDefaultAgentId');
    await service.start({ userId: 'u1' });
    expect(spy).toHaveBeenCalledWith('u1');
  });

  it('does not resolve a default agent when one is given', async () => {
    const spy = jest.spyOn(repo, 'resolveDefaultAgentId');
    await service.start({ userId: 'u1', agentId: 'agent_custom' });
    expect(spy).not.toHaveBeenCalled();
  });

  it('closes the room when ending a session', async () => {
    await service.start({ userId: 'u1' });
    await service.end('vs_1', 'u1');

    expect(transport.closed).toContain('mindos-vs_1');
    expect(repo.rows.get('vs_1')?.status).toBe('ENDED');
  });

  it('rejects operations on a session the user does not own', async () => {
    await service.start({ userId: 'u1' });

    // userId scoping is enforced even though auth is disabled — that is what
    // keeps a future tenancy change a schema migration, not a query audit.
    await expect(service.end('vs_1', 'someone-else')).rejects.toThrow(
      VoiceSessionNotFoundError,
    );
    await expect(service.get('vs_1', 'someone-else')).rejects.toThrow(
      VoiceSessionNotFoundError,
    );
  });

  it('throws when refreshing a token for an unknown session', async () => {
    await expect(service.refreshToken('nope', 'u1')).rejects.toThrow(
      VoiceSessionNotFoundError,
    );
  });

  it('records interruptions against the session', async () => {
    await service.start({ userId: 'u1' });
    await service.recordInterruption('vs_1');
    await service.recordInterruption('vs_1');
    expect(repo.rows.get('vs_1')?.interruptionCount).toBe(2);
  });
});
