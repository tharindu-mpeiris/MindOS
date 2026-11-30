import { ConfirmationService } from './confirmation.service';

/**
 * The confirmation gate is a security boundary
 * (docs/architecture/08-security.md#mitigations). Its defining property is
 * that it fails CLOSED: anything other than an explicit approval means the
 * tool does not run.
 */
describe('ConfirmationService', () => {
  let service: ConfirmationService;

  beforeEach(() => {
    service = new ConfirmationService();
  });

  it('resolves true on explicit approval', async () => {
    const pending = service.request('t1', 'e1', 'send_email', 'Send it?');
    expect(service.resolve('e1', true)).toBe(true);
    await expect(pending).resolves.toBe(true);
  });

  it('resolves false on explicit decline', async () => {
    const pending = service.request('t1', 'e1', 'send_email', 'Send it?');
    service.resolve('e1', false);
    await expect(pending).resolves.toBe(false);
  });

  it('declines when the turn is cancelled by barge-in', async () => {
    const pending = service.request('t1', 'e1', 'send_email', 'Send it?');
    service.cancelTurn('t1');
    await expect(pending).resolves.toBe(false);
  });

  it('declines when the abort signal fires', async () => {
    const ac = new AbortController();
    const pending = service.request(
      't1',
      'e1',
      'send_email',
      'Send it?',
      ac.signal,
    );
    ac.abort();
    await expect(pending).resolves.toBe(false);
  });

  it('ignores a reply for an unknown or expired execution', () => {
    // A late reply to a timed-out confirmation must not execute anything.
    expect(service.resolve('never-existed', true)).toBe(false);
  });

  it('ignores a second reply for an already-settled execution', async () => {
    const pending = service.request('t1', 'e1', 'send_email', 'Send it?');
    service.resolve('e1', false);
    await expect(pending).resolves.toBe(false);
    // A duplicate "approve" must not resurrect a declined call.
    expect(service.resolve('e1', true)).toBe(false);
  });

  it('only cancels confirmations belonging to the cancelled turn', async () => {
    const a = service.request('t1', 'e1', 'send_email', '?');
    const b = service.request('t2', 'e2', 'create_event', '?');

    service.cancelTurn('t1');
    await expect(a).resolves.toBe(false);

    expect(service.pendingFor('t2')).toHaveLength(1);
    service.resolve('e2', true);
    await expect(b).resolves.toBe(true);
  });

  it('tracks pending confirmations per turn', () => {
    void service.request('t1', 'e1', 'send_email', '?');
    void service.request('t1', 'e2', 'create_event', '?');
    void service.request('t2', 'e3', 'create_event', '?');

    expect(service.pendingFor('t1')).toHaveLength(2);
    expect(service.pendingFor('t2')).toHaveLength(1);

    service.cancelTurn('t1');
    service.cancelTurn('t2');
  });
});
