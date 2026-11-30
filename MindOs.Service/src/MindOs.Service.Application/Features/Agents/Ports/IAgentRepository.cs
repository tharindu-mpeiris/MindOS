using MindOs.Service.Application.Abstractions.Persistence;
using MindOs.Service.Domain.Features.Agents;

namespace MindOs.Service.Application.Features.Agents.Ports;

/// <summary>Write-side access to the <see cref="Agent"/> aggregate.</summary>
public interface IAgentRepository : IRepository<Agent, Guid>
{
    /// <summary>The user's active general-purpose assistant, if one exists.</summary>
    /// <param name="userId">The owner.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The agent, or <see langword="null"/>.</returns>
    Task<Agent?> FindDefaultAssistantAsync(Guid userId, CancellationToken cancellationToken = default);
}

/// <summary>Write-side access to the <see cref="AgentSession"/> aggregate.</summary>
public interface IAgentSessionRepository : IRepository<AgentSession, Guid>;
