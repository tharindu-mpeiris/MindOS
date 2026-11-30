using System.Collections.Frozen;
using MindOs.Service.Domain.Common;

namespace MindOs.Service.Domain.Features.Agents;

/// <summary>
/// Raised when a turn is asked to make a transition the machine does not allow.
/// </summary>
/// <remarks>
/// An exception rather than a <see cref="Result"/>: an illegal transition is a
/// programming error in the runtime, not a condition a caller can handle.
/// Tolerating it silently is how a state machine degrades into a bag of
/// booleans.
/// </remarks>
public sealed class IllegalTurnTransitionException : InvalidOperationException
{
    /// <summary>Initialises the exception.</summary>
    /// <param name="from">The state the turn was in.</param>
    /// <param name="to">The state it was asked to enter.</param>
    public IllegalTurnTransitionException(TurnState from, TurnState to)
        : base($"Illegal turn transition {from} → {to}.")
    {
        From = from;
        To = to;
    }

    /// <summary>Initialises the exception.</summary>
    public IllegalTurnTransitionException()
    {
    }

    /// <summary>Initialises the exception.</summary>
    /// <param name="message">The message.</param>
    public IllegalTurnTransitionException(string message)
        : base(message)
    {
    }

    /// <summary>Initialises the exception.</summary>
    /// <param name="message">The message.</param>
    /// <param name="innerException">The cause.</param>
    public IllegalTurnTransitionException(string message, Exception innerException)
        : base(message, innerException)
    {
    }

    /// <summary>The state the turn was in.</summary>
    public TurnState From { get; }

    /// <summary>The state it was asked to enter.</summary>
    public TurnState To { get; }
}

/// <summary>
/// Tracks one turn's progress through <see cref="TurnState"/>, keeping the
/// transition trail for diagnostics.
/// </summary>
/// <remarks>
/// <para>
/// The trail exists because "how did this turn end up recovering" is otherwise
/// unanswerable from logs, and because the per-state timings it yields are what
/// the latency breakdown is built from.
/// </para>
/// <para>
/// Every active state is interruptible, tool execution included — a user must
/// be able to cut off a slow search. <see cref="TurnState.Interrupted"/>
/// reconciles before returning to listening rather than resetting, and
/// <see cref="TurnState.Failed"/> returns to idle rather than being terminal,
/// so one failed turn does not end the session.
/// </para>
/// </remarks>
public sealed class TurnStateMachine
{
    private static readonly FrozenDictionary<TurnState, TurnState[]> Transitions =
        new Dictionary<TurnState, TurnState[]>
        {
            [TurnState.Idle] = [TurnState.Listening, TurnState.ContextBuild],
            [TurnState.Listening] = [TurnState.Transcribing, TurnState.Interrupted, TurnState.Idle],
            [TurnState.Transcribing] = [TurnState.Listening, TurnState.ContextBuild, TurnState.Interrupted],
            [TurnState.ContextBuild] = [TurnState.Reasoning, TurnState.Failed, TurnState.Interrupted],
            [TurnState.Reasoning] =
            [
                TurnState.ToolExec,
                TurnState.Responding,
                TurnState.Recovering,
                TurnState.Interrupted,
            ],
            [TurnState.ToolExec] =
            [
                TurnState.Reasoning,
                TurnState.AwaitingConfirm,
                TurnState.Recovering,
                TurnState.Interrupted,
            ],
            [TurnState.AwaitingConfirm] = [TurnState.ToolExec, TurnState.Reasoning, TurnState.Interrupted],
            [TurnState.Responding] = [TurnState.Speaking, TurnState.Idle, TurnState.Interrupted],
            [TurnState.Speaking] = [TurnState.Idle, TurnState.Interrupted],
            [TurnState.Interrupted] = [TurnState.Listening, TurnState.Idle],
            [TurnState.Recovering] = [TurnState.Reasoning, TurnState.Handoff, TurnState.Failed],
            [TurnState.Handoff] = [TurnState.Idle],
            [TurnState.Failed] = [TurnState.Idle],
        }.ToFrozenDictionary();

    private static readonly FrozenSet<TurnState> Interruptible = new[]
    {
        TurnState.Listening,
        TurnState.Transcribing,
        TurnState.ContextBuild,
        TurnState.Reasoning,
        TurnState.ToolExec,
        TurnState.AwaitingConfirm,
        TurnState.Responding,
        TurnState.Speaking,
    }.ToFrozenSet();

    private readonly List<(TurnState State, DateTimeOffset At)> _history = [];

    /// <summary>Starts a machine.</summary>
    /// <param name="startedAt">When the turn began.</param>
    /// <param name="initial">Starting state.</param>
    public TurnStateMachine(DateTimeOffset startedAt, TurnState initial = TurnState.Idle)
    {
        State = initial;
        _history.Add((initial, startedAt));
    }

    /// <summary>The current state.</summary>
    public TurnState State { get; private set; }

    /// <summary>Every state the turn has been in, in order.</summary>
    public IReadOnlyList<TurnState> Trail =>
        _history.ConvertAll(entry => entry.State);

    /// <summary>Whether the turn can be cut off right now.</summary>
    public bool CanBeInterrupted => Interruptible.Contains(State);

    /// <summary>Whether a transition is allowed.</summary>
    /// <param name="from">The current state.</param>
    /// <param name="to">The proposed state.</param>
    /// <returns><see langword="true"/> when the transition is legal.</returns>
    public static bool CanTransition(TurnState from, TurnState to) =>
        Transitions.TryGetValue(from, out var allowed) && Array.IndexOf(allowed, to) >= 0;

    /// <summary>Whether a turn in this state is doing interruptible work.</summary>
    /// <param name="state">The state.</param>
    /// <returns><see langword="true"/> when it can be interrupted.</returns>
    public static bool IsInterruptible(TurnState state) => Interruptible.Contains(state);

    /// <summary>Moves to a new state.</summary>
    /// <param name="next">The new state.</param>
    /// <param name="at">When the transition happened.</param>
    /// <exception cref="IllegalTurnTransitionException">
    /// The transition is not allowed from the current state.
    /// </exception>
    public void Transition(TurnState next, DateTimeOffset at)
    {
        if (!CanTransition(State, next))
        {
            throw new IllegalTurnTransitionException(State, next);
        }

        State = next;
        _history.Add((next, at));
    }

    /// <summary>
    /// Moves to a new state if the transition is legal, reporting whether it
    /// happened.
    /// </summary>
    /// <remarks>
    /// For racy paths such as barge-in, where the turn may have finished
    /// between the interrupt arriving and being applied. There the transition
    /// failing is expected, not exceptional.
    /// </remarks>
    /// <param name="next">The new state.</param>
    /// <param name="at">When the transition happened.</param>
    /// <returns><see langword="true"/> when the move was made.</returns>
    public bool TryTransition(TurnState next, DateTimeOffset at)
    {
        if (!CanTransition(State, next))
        {
            return false;
        }

        Transition(next, at);
        return true;
    }

    /// <summary>
    /// Time spent in each state, summed across repeat visits.
    /// </summary>
    /// <remarks>
    /// Feeds the per-turn latency breakdown. The state the turn is currently in
    /// is excluded, because it has not been left yet and its duration is not
    /// known.
    /// </remarks>
    /// <returns>Duration per state.</returns>
    public IReadOnlyDictionary<TurnState, TimeSpan> Timings()
    {
        var totals = new Dictionary<TurnState, TimeSpan>();

        for (var i = 0; i < _history.Count - 1; i++)
        {
            var (state, at) = _history[i];
            var elapsed = _history[i + 1].At - at;

            totals[state] = totals.TryGetValue(state, out var running)
                ? running + elapsed
                : elapsed;
        }

        return totals;
    }
}
