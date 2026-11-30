using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Agents;

/// <summary>
/// A configured agent: its prompt, model, tool allowance and handoff targets.
/// </summary>
public sealed class Agent : AggregateRoot<Guid>, IAuditableEntity
{
    /// <summary>Tool round trips allowed in one turn unless overridden.</summary>
    public const int DefaultMaxIterations = 8;

    /// <summary>Sampling temperature used unless overridden.</summary>
    public const double DefaultTemperature = 0.6;

    private Agent(
        Guid id,
        Guid userId,
        string name,
        AgentKind kind,
        string model,
        string promptId)
        : base(id)
    {
        UserId = userId;
        Name = name;
        Kind = kind;
        Model = model;
        PromptId = promptId;
        PromptVersion = 1;
        SystemPrompt = string.Empty;
        Tools = [];
        HandoffTargets = [];
        Config = "{}";
        VoiceConfig = "{}";
        MaxIterations = DefaultMaxIterations;
        Temperature = DefaultTemperature;
        IsActive = true;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private Agent()
    {
        Name = string.Empty;
        Model = string.Empty;
        PromptId = string.Empty;
        SystemPrompt = string.Empty;
        Tools = [];
        HandoffTargets = [];
        Config = "{}";
        VoiceConfig = "{}";
    }

    /// <summary>The owning user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Display name, used as the callsign on the HUD.</summary>
    public string Name { get; private set; }

    /// <summary>What the agent is for.</summary>
    public string? Description { get; private set; }

    /// <summary>Which role the agent plays.</summary>
    public AgentKind Kind { get; private set; }

    /// <summary>
    /// Inline prompt override. Empty when the agent uses the registered prompt
    /// named by <see cref="PromptId"/>.
    /// </summary>
    public string SystemPrompt { get; private set; }

    /// <summary>
    /// Which registered prompt the agent runs, so prompts can be versioned
    /// independently of the agent row.
    /// </summary>
    public string PromptId { get; private set; }

    /// <summary>Which revision of that prompt is in use.</summary>
    public int PromptVersion { get; private set; }

    /// <summary>The model this agent runs on.</summary>
    public string Model { get; private set; }

    /// <summary>Sampling temperature.</summary>
    public double Temperature { get; private set; }

    /// <summary>
    /// Hard cap on reasoning-to-tool round trips in one turn.
    /// </summary>
    /// <remarks>
    /// What stops a loop between a model that keeps calling a tool and a tool
    /// that keeps returning something the model wants to act on.
    /// </remarks>
    public int MaxIterations { get; private set; }

    /// <summary>Names of the tools the agent may call.</summary>
    public IReadOnlyList<string> Tools { get; private set; }

    /// <summary>Agents this one may hand a session off to.</summary>
    public IReadOnlyList<string> HandoffTargets { get; private set; }

    /// <summary>Free-form configuration document, stored as JSONB.</summary>
    public string Config { get; private set; }

    /// <summary>Voice-specific configuration document, stored as JSONB.</summary>
    public string VoiceConfig { get; private set; }

    /// <summary>Whether the agent can be selected for new sessions.</summary>
    public bool IsActive { get; private set; }

    /// <inheritdoc />
    public DateTimeOffset CreatedAt { get; set; }

    /// <inheritdoc />
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Creates an agent.</summary>
    /// <param name="userId">The owning user.</param>
    /// <param name="name">Display name.</param>
    /// <param name="kind">Which role it plays.</param>
    /// <param name="model">The configured model.</param>
    /// <param name="promptId">Which registered prompt to run.</param>
    /// <returns>The agent, or a validation failure.</returns>
    public static Result<Agent> Create(
        Guid userId,
        string name,
        AgentKind kind,
        string model,
        string promptId)
    {
        if (string.IsNullOrWhiteSpace(name))
        {
            return Result.Failure<Agent>(
                DomainError.Validation("agent.name_required", "An agent needs a name."));
        }

        ArgumentException.ThrowIfNullOrWhiteSpace(model);
        ArgumentException.ThrowIfNullOrWhiteSpace(promptId);

        return Result.Success(new Agent(Guid.CreateVersion7(), userId, name.Trim(), kind, model, promptId));
    }

    /// <summary>Whether the agent is permitted to call a tool.</summary>
    /// <param name="toolName">The tool.</param>
    /// <returns><see langword="true"/> when the tool is allowed.</returns>
    public bool AllowsTool(string toolName) =>
        Tools.Contains(toolName, StringComparer.Ordinal);

    /// <summary>Whether the agent may hand off to another.</summary>
    /// <param name="agentName">The target agent's name.</param>
    /// <returns><see langword="true"/> when the handoff is allowed.</returns>
    public bool AllowsHandoffTo(string agentName) =>
        HandoffTargets.Contains(agentName, StringComparer.Ordinal);

    /// <summary>Replaces the tool allowance.</summary>
    /// <param name="tools">The tools the agent may call.</param>
    public void SetTools(IReadOnlyList<string> tools) => Tools = tools ?? [];

    /// <summary>Replaces the handoff targets.</summary>
    /// <param name="targets">The agents this one may hand off to.</param>
    public void SetHandoffTargets(IReadOnlyList<string> targets) => HandoffTargets = targets ?? [];

    /// <summary>Points the agent at a different prompt revision.</summary>
    /// <param name="promptId">The registered prompt.</param>
    /// <param name="promptVersion">Which revision.</param>
    public void SetPrompt(string promptId, int promptVersion)
    {
        if (string.IsNullOrWhiteSpace(promptId))
        {
            return;
        }

        PromptId = promptId;
        PromptVersion = promptVersion < 1 ? 1 : promptVersion;
    }

    /// <summary>Enables or disables the agent for new sessions.</summary>
    /// <param name="active">Whether it should be selectable.</param>
    public void SetActive(bool active) => IsActive = active;
}
