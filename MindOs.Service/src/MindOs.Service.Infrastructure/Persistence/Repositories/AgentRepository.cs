using Microsoft.EntityFrameworkCore;
using MindOs.Service.Application.Features.Agents.Ports;
using MindOs.Service.Domain.Enums;
using MindOs.Service.Domain.Features.Agents;

namespace MindOs.Service.Infrastructure.Persistence.Repositories;

/// <summary>EF Core implementation of <see cref="IAgentRepository"/>.</summary>
internal sealed class AgentRepository : Repository<Agent, Guid>, IAgentRepository
{
    public AgentRepository(MindOsDbContext context) : base(context)
    {
    }

    /// <inheritdoc />
    public async Task<Agent?> FindDefaultAssistantAsync(Guid userId, CancellationToken cancellationToken = default) =>
        await Set
            .Where(agent => agent.UserId == userId && agent.IsActive && agent.Kind == AgentKind.Assistant)
            // Oldest first: the assistant a user started with stays their
            // default even after they add more.
            .OrderBy(agent => agent.CreatedAt)
            .FirstOrDefaultAsync(cancellationToken);
}

/// <summary>EF Core implementation of <see cref="IAgentSessionRepository"/>.</summary>
internal sealed class AgentSessionRepository : Repository<AgentSession, Guid>, IAgentSessionRepository
{
    public AgentSessionRepository(MindOsDbContext context) : base(context)
    {
    }
}
