using System.Reflection;
using Microsoft.EntityFrameworkCore;
using MindOs.Service.Domain.Features.Agents;
using MindOs.Service.Domain.Features.Conversations;
using MindOs.Service.Domain.Features.Graph;
using MindOs.Service.Domain.Features.Identity;
using MindOs.Service.Domain.Features.Knowledge;
using MindOs.Service.Domain.Features.Mcp;
using MindOs.Service.Domain.Features.Memories;
using MindOs.Service.Domain.Features.Missions;
using MindOs.Service.Domain.Features.Security;
using MindOs.Service.Domain.Features.Telemetry;
using MindOs.Service.Domain.Features.Tools;
using MindOs.Service.Domain.Features.Voice;
using MindOs.Service.Domain.Features.Workspace;
using MindOs.Service.Infrastructure.Persistence.Converters;

namespace MindOs.Service.Infrastructure.Persistence;

/// <summary>
/// The EF Core model for MindOS.
/// </summary>
/// <remarks>
/// <para>
/// Only aggregate roots get a <see cref="DbSet{TEntity}"/>. Child entities —
/// a mission's phases, a user's linked accounts — are reachable only through
/// their root, which is what stops a caller loading or mutating one behind its
/// root's invariants.
/// </para>
/// <para>
/// Columns and tables are snake_case by convention rather than by per-property
/// attributes, and every enum is converted by one rule in
/// <see cref="ConfigureConventions"/>. Between them, the entity configurations
/// are left to express only what is genuinely per-entity: keys, indexes,
/// relationships and lengths.
/// </para>
/// </remarks>
public sealed class MindOsDbContext : DbContext
{
    /// <summary>Initialises the context.</summary>
    /// <param name="options">Provider and connection options.</param>
    public MindOsDbContext(DbContextOptions<MindOsDbContext> options)
        : base(options)
    {
    }

    /// <summary>People who sign in and own content.</summary>
    public DbSet<User> Users => Set<User>();

    /// <summary>Signed-in sessions and their refresh-token families.</summary>
    public DbSet<UserSession> UserSessions => Set<UserSession>();

    /// <summary>Email confirmation and sign-in tokens.</summary>
    public DbSet<VerificationToken> VerificationTokens => Set<VerificationToken>();

    /// <summary>Agent runs against a directive.</summary>
    public DbSet<Mission> Missions => Set<Mission>();

    /// <summary>Mission terminal-log lines.</summary>
    public DbSet<MissionEvent> MissionEvents => Set<MissionEvent>();

    /// <summary>Mission gauge readings.</summary>
    public DbSet<MissionMetricSample> MissionMetricSamples => Set<MissionMetricSample>();

    /// <summary>Typed conversation threads.</summary>
    public DbSet<Chat> Chats => Set<Chat>();

    /// <summary>Messages within those threads.</summary>
    public DbSet<Message> Messages => Set<Message>();

    /// <summary>Durable facts retained about the user.</summary>
    public DbSet<Memory> Memories => Set<Memory>();

    /// <summary>Notes the user wrote.</summary>
    public DbSet<Note> Notes => Set<Note>();

    /// <summary>Uploaded files.</summary>
    public DbSet<FileAsset> Files => Set<FileAsset>();

    /// <summary>Text admitted to the retrieval corpus.</summary>
    public DbSet<Document> Documents => Set<Document>();

    /// <summary>Embedded chunks and their vectors.</summary>
    public DbSet<Embedding> Embeddings => Set<Embedding>();

    /// <summary>To-do items.</summary>
    public DbSet<TaskItem> Tasks => Set<TaskItem>();

    /// <summary>Calendar entries.</summary>
    public DbSet<CalendarEvent> CalendarEvents => Set<CalendarEvent>();

    /// <summary>Knowledge-graph concepts.</summary>
    public DbSet<GraphNode> GraphNodes => Set<GraphNode>();

    /// <summary>Knowledge-graph relations.</summary>
    public DbSet<GraphEdge> GraphEdges => Set<GraphEdge>();

    /// <summary>Configured agents.</summary>
    public DbSet<Agent> Agents => Set<Agent>();

    /// <summary>Non-conversational agent invocations.</summary>
    public DbSet<AgentRun> AgentRuns => Set<AgentRun>();

    /// <summary>Conversations with an agent.</summary>
    public DbSet<AgentSession> AgentSessions => Set<AgentSession>();

    /// <summary>Individual exchanges within those conversations.</summary>
    public DbSet<AgentTurn> AgentTurns => Set<AgentTurn>();

    /// <summary>Spoken sessions and their transport state.</summary>
    public DbSet<VoiceSession> VoiceSessions => Set<VoiceSession>();

    /// <summary>Tool calls made on an agent's behalf.</summary>
    public DbSet<ToolExecution> ToolExecutions => Set<ToolExecution>();

    /// <summary>Configured Model Context Protocol servers.</summary>
    public DbSet<McpServer> McpServers => Set<McpServer>();

    /// <summary>Encrypted third-party secrets.</summary>
    public DbSet<Credential> Credentials => Set<Credential>();

    /// <summary>Records of what changed and who changed it.</summary>
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();

    /// <summary>Pre-aggregated turn statistics.</summary>
    public DbSet<TurnMetric> TurnMetrics => Set<TurnMetric>();

    /// <inheritdoc />
    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        ArgumentNullException.ThrowIfNull(configurationBuilder);

        base.ConfigureConventions(configurationBuilder);

        // Every enum in the domain assembly is stored as its wire name, found
        // by reflection rather than listed. Thirty-two explicit registrations
        // would be thirty-two chances to forget one, and the symptom of
        // forgetting is an integer in a column the client reads as a string.
        foreach (var enumType in DomainEnumTypes())
        {
            var converter = typeof(EnumWireConverter<>).MakeGenericType(enumType);

            configurationBuilder.Properties(enumType).HaveConversion(converter);
        }

        // Unbounded text is the right default for this model: notes, documents,
        // prompts and transcripts have no natural limit, and the few columns
        // that do are capped in their own configuration.
        configurationBuilder.Properties<string>().AreUnicode();
    }

    /// <inheritdoc />
    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        ArgumentNullException.ThrowIfNull(modelBuilder);

        base.OnModelCreating(modelBuilder);

        // pgvector has to exist before the embeddings table can be created, so
        // the migration declares it rather than relying on the container's
        // init script having run.
        modelBuilder.HasPostgresExtension("vector");

        // Trigram indexes back the fuzzy title and content search.
        modelBuilder.HasPostgresExtension("pg_trgm");

        modelBuilder.ApplyConfigurationsFromAssembly(Assembly.GetExecutingAssembly());

        ConfigureDomainAssignedKeys(modelBuilder);
    }

    /// <summary>
    /// Declares every <see cref="Guid"/> primary key as assigned by the domain,
    /// not by the store.
    /// </summary>
    /// <remarks>
    /// Not cosmetic. Left as the default <c>ValueGeneratedOnAdd</c>, EF treats a
    /// key that already has a value as evidence that the row exists, so a child
    /// entity added to a loaded parent's collection — a second provider account
    /// on an existing user — is sent as an UPDATE against a row that was never
    /// inserted, which fails as a concurrency conflict. The aggregates mint
    /// their own UUID v7 identifiers, so saying so here is both correct and
    /// what makes those inserts work.
    /// </remarks>
    private static void ConfigureDomainAssignedKeys(ModelBuilder modelBuilder)
    {
        foreach (var entityType in modelBuilder.Model.GetEntityTypes())
        {
            var key = entityType.FindPrimaryKey();

            if (key?.Properties is [{ ClrType: var clrType } property] && clrType == typeof(Guid))
            {
                property.ValueGenerated = Microsoft.EntityFrameworkCore.Metadata.ValueGenerated.Never;
            }
        }
    }

    private static IEnumerable<Type> DomainEnumTypes() =>
        typeof(User).Assembly
            .GetTypes()
            .Where(type => type is { IsEnum: true, IsPublic: true });
}
