using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using MindOs.Service.Domain.Features.Agents;
using MindOs.Service.Domain.Features.Conversations;
using MindOs.Service.Domain.Features.Identity;

namespace MindOs.Service.Infrastructure.Persistence.Configurations;

/// <summary>Maps <see cref="Agent"/>.</summary>
public sealed class AgentConfiguration : IEntityTypeConfiguration<Agent>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<Agent> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("agents");
        builder.HasKey(agent => agent.Id);

        builder.Property(agent => agent.Name).HasMaxLength(200).IsRequired();
        builder.Property(agent => agent.Description).HasMaxLength(1000);
        builder.Property(agent => agent.Kind).HasMaxLength(32).IsRequired();
        builder.Property(agent => agent.SystemPrompt).IsRequired();
        builder.Property(agent => agent.PromptId).HasMaxLength(128).IsRequired();
        builder.Property(agent => agent.Model).HasMaxLength(128).IsRequired();
        builder.Property(agent => agent.Tools).HasColumnType("text[]").IsRequired();
        builder.Property(agent => agent.HandoffTargets).HasColumnType("text[]").IsRequired();
        builder.Property(agent => agent.Config).HasColumnType("jsonb").IsRequired();
        builder.Property(agent => agent.VoiceConfig).HasColumnType("jsonb").IsRequired();

        builder.HasIndex(agent => new { agent.UserId, agent.IsActive });

        builder.HasOne<User>()
            .WithMany()
            .HasForeignKey(agent => agent.UserId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>Maps <see cref="AgentRun"/>.</summary>
public sealed class AgentRunConfiguration : IEntityTypeConfiguration<AgentRun>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<AgentRun> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("agent_runs");
        builder.HasKey(run => run.Id);

        builder.Property(run => run.Status).HasMaxLength(32).IsRequired();
        builder.Property(run => run.Input).HasColumnType("jsonb").IsRequired();
        builder.Property(run => run.Output).HasColumnType("jsonb");
        builder.Property(run => run.Steps).HasColumnType("jsonb").IsRequired();

        builder.HasIndex(run => run.AgentId);
        builder.HasIndex(run => run.UserId);

        builder.HasOne<Agent>()
            .WithMany()
            .HasForeignKey(run => run.AgentId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>Maps <see cref="AgentSession"/>.</summary>
public sealed class AgentSessionConfiguration : IEntityTypeConfiguration<AgentSession>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<AgentSession> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("agent_sessions");
        builder.HasKey(session => session.Id);

        builder.Property(session => session.Modality).HasMaxLength(32).IsRequired();
        builder.Property(session => session.Status).HasMaxLength(32).IsRequired();
        builder.Property(session => session.Metadata).HasColumnType("jsonb").IsRequired();

        // numeric(10,6): tenths of a microdollar, which is finer than any
        // provider prices at, and exact rather than approximate.
        builder.Property(session => session.TotalCostUsd).HasPrecision(10, 6);

        builder.HasIndex(session => new { session.UserId, session.StartedAt })
            .IsDescending(false, true);
        builder.HasIndex(session => new { session.UserId, session.Status });
        builder.HasIndex(session => session.AgentId);

        builder.HasOne<User>()
            .WithMany()
            .HasForeignKey(session => session.UserId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasOne<Chat>()
            .WithMany()
            .HasForeignKey(session => session.ChatId)
            .OnDelete(DeleteBehavior.SetNull);
    }
}

/// <summary>Maps <see cref="AgentTurn"/> and its latency and usage value objects.</summary>
public sealed class AgentTurnConfiguration : IEntityTypeConfiguration<AgentTurn>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<AgentTurn> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("agent_turns");
        builder.HasKey(turn => turn.Id);

        builder.Property(turn => turn.Input).IsRequired();
        builder.Property(turn => turn.InputSource).HasMaxLength(32).IsRequired();
        builder.Property(turn => turn.Status).HasMaxLength(32).IsRequired();
        builder.Property(turn => turn.State).HasMaxLength(32).IsRequired();
        builder.Property(turn => turn.ErrorClass).HasMaxLength(128);
        builder.Property(turn => turn.PromptId).HasMaxLength(128);
        builder.Property(turn => turn.Model).HasMaxLength(128);
        builder.Property(turn => turn.Metadata).HasColumnType("jsonb").IsRequired();
        builder.Property(turn => turn.RetrievedMemoryIds).HasColumnType("uuid[]").IsRequired();
        builder.Property(turn => turn.RetrievedChunkIds).HasColumnType("uuid[]").IsRequired();

        // Grouped in the domain, flat in the database: the same seven columns
        // the legacy table had, so the telemetry queries are unchanged.
        builder.ComplexProperty(turn => turn.Latency, latency =>
        {
            latency.Property(value => value.TimeToFirstTokenMs).HasColumnName("ttft_ms");
            latency.Property(value => value.FirstAudioMs).HasColumnName("first_audio_ms");
            latency.Property(value => value.TotalMs).HasColumnName("total_ms");
            latency.Property(value => value.ContextMs).HasColumnName("context_ms");
            latency.Property(value => value.SpeechToTextMs).HasColumnName("stt_ms");
            latency.Property(value => value.TextToSpeechTtfbMs).HasColumnName("tts_ttfb_ms");
            latency.Property(value => value.InterruptedAtMs).HasColumnName("interrupted_at_ms");
        });

        builder.ComplexProperty(turn => turn.Usage, usage =>
        {
            usage.Property(value => value.InputTokens).HasColumnName("input_tokens");
            usage.Property(value => value.OutputTokens).HasColumnName("output_tokens");
            usage.Property(value => value.CachedTokens).HasColumnName("cached_tokens");
            usage.Property(value => value.CostUsd).HasColumnName("cost_usd").HasPrecision(10, 6);
        });

        builder.HasIndex(turn => new { turn.UserId, turn.StartedAt }).IsDescending(false, true);
        builder.HasIndex(turn => new { turn.Status, turn.StartedAt });
        builder.HasIndex(turn => new { turn.SessionId, turn.Index }).IsUnique();

        builder.HasOne<AgentSession>()
            .WithMany()
            .HasForeignKey(turn => turn.SessionId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}
