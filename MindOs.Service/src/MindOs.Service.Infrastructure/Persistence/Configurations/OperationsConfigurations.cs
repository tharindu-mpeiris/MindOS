using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using MindOs.Service.Domain.Features.Agents;
using MindOs.Service.Domain.Features.Identity;
using MindOs.Service.Domain.Features.Mcp;
using MindOs.Service.Domain.Features.Security;
using MindOs.Service.Domain.Features.Telemetry;
using MindOs.Service.Domain.Features.Tools;
using MindOs.Service.Domain.Features.Voice;

namespace MindOs.Service.Infrastructure.Persistence.Configurations;

/// <summary>Maps <see cref="VoiceSession"/>.</summary>
public sealed class VoiceSessionConfiguration : IEntityTypeConfiguration<VoiceSession>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<VoiceSession> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("voice_sessions");
        builder.HasKey(session => session.Id);

        builder.Property(session => session.RoomName).HasMaxLength(256).IsRequired();
        builder.Property(session => session.Status).HasMaxLength(32).IsRequired();
        builder.Property(session => session.Locale).HasMaxLength(16).IsRequired();
        builder.Property(session => session.SpeechToTextProvider).HasMaxLength(64);
        builder.Property(session => session.TextToSpeechProvider).HasMaxLength(64);
        builder.Property(session => session.RecordingKey).HasMaxLength(1024);
        builder.Property(session => session.EndReason).HasMaxLength(128);
        builder.Property(session => session.Metadata).HasColumnType("jsonb").IsRequired();

        // The transport joins a client to a room by name, so that lookup has
        // to be exact and fast.
        builder.HasIndex(session => session.RoomName).IsUnique();
        builder.HasIndex(session => new { session.UserId, session.StartedAt })
            .IsDescending(false, true);
        builder.HasIndex(session => session.Status);

        builder.HasOne<AgentSession>()
            .WithMany()
            .HasForeignKey(session => session.AgentSessionId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>Maps <see cref="ToolExecution"/>.</summary>
public sealed class ToolExecutionConfiguration : IEntityTypeConfiguration<ToolExecution>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<ToolExecution> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("tool_executions");
        builder.HasKey(execution => execution.Id);

        builder.Property(execution => execution.ToolName).HasMaxLength(200).IsRequired();
        builder.Property(execution => execution.ToolSource).HasMaxLength(32).IsRequired();
        builder.Property(execution => execution.SideEffect).HasMaxLength(32).IsRequired();
        builder.Property(execution => execution.Arguments).HasColumnType("jsonb").IsRequired();
        builder.Property(execution => execution.Result).HasColumnType("jsonb");
        builder.Property(execution => execution.ErrorClass).HasMaxLength(128);
        builder.Property(execution => execution.ErrorMessage).HasMaxLength(2000);
        builder.Property(execution => execution.IdempotencyKey).HasMaxLength(200);

        builder.HasIndex(execution => execution.TurnId);
        builder.HasIndex(execution => new { execution.UserId, execution.ToolName, execution.CreatedAt })
            .IsDescending(false, false, true);

        // Backs the tool reliability panel: success rate per tool over time.
        builder.HasIndex(execution => new { execution.ToolName, execution.Ok, execution.CreatedAt });

        // A retry must find the previous attempt, which is what makes the
        // idempotency key worth storing at all.
        builder.HasIndex(execution => new { execution.UserId, execution.IdempotencyKey })
            .IsUnique()
            .HasFilter("idempotency_key IS NOT NULL");

        builder.HasOne<AgentTurn>()
            .WithMany()
            .HasForeignKey(execution => execution.TurnId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasOne<McpServer>()
            .WithMany()
            .HasForeignKey(execution => execution.McpServerId)
            .OnDelete(DeleteBehavior.SetNull);
    }
}

/// <summary>Maps <see cref="McpServer"/>.</summary>
public sealed class McpServerConfiguration : IEntityTypeConfiguration<McpServer>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<McpServer> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("mcp_servers");
        builder.HasKey(server => server.Id);

        builder.Property(server => server.Name).HasMaxLength(200).IsRequired();
        builder.Property(server => server.Description).HasMaxLength(1000);
        builder.Property(server => server.Transport).HasMaxLength(32).IsRequired();
        builder.Property(server => server.Command).HasMaxLength(1024);
        builder.Property(server => server.Args).HasColumnType("text[]").IsRequired();
        builder.Property(server => server.Url).HasMaxLength(2048);
        builder.Property(server => server.Headers).HasColumnType("jsonb").IsRequired();
        builder.Property(server => server.Environment).HasColumnType("jsonb").IsRequired();
        builder.Property(server => server.Status).HasMaxLength(32).IsRequired();
        builder.Property(server => server.LastError).HasMaxLength(2000);

        builder.HasIndex(server => new { server.UserId, server.Enabled });
        builder.HasIndex(server => new { server.UserId, server.Name }).IsUnique();

        // At most one default per user, expressed as a filtered unique index so
        // the database enforces it rather than the handler hoping to.
        builder.HasIndex(server => server.UserId)
            .IsUnique()
            .HasFilter("is_default")
            .HasDatabaseName("ix_mcp_servers_one_default_per_user");

        builder.HasOne<User>()
            .WithMany()
            .HasForeignKey(server => server.UserId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>Maps <see cref="Credential"/>.</summary>
public sealed class CredentialConfiguration : IEntityTypeConfiguration<Credential>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<Credential> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("credentials");
        builder.HasKey(credential => credential.Id);

        builder.Property(credential => credential.Name).HasMaxLength(200).IsRequired();
        builder.Property(credential => credential.Kind).HasMaxLength(32).IsRequired();
        builder.Property(credential => credential.Ciphertext).HasColumnType("bytea").IsRequired();
        builder.Property(credential => credential.KeyId).HasMaxLength(128).IsRequired();
        builder.Property(credential => credential.Scopes).HasColumnType("text[]").IsRequired();

        builder.HasIndex(credential => new { credential.UserId, credential.Name }).IsUnique();

        // Lets a key rotation find everything still wrapped with the old key.
        builder.HasIndex(credential => credential.KeyId);

        builder.HasOne<User>()
            .WithMany()
            .HasForeignKey(credential => credential.UserId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>Maps <see cref="AuditLog"/>.</summary>
public sealed class AuditLogConfiguration : IEntityTypeConfiguration<AuditLog>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<AuditLog> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("audit_logs");
        builder.HasKey(entry => entry.Id);

        builder.Property(entry => entry.Actor).HasMaxLength(32).IsRequired();
        builder.Property(entry => entry.Action).HasMaxLength(128).IsRequired();
        builder.Property(entry => entry.Resource).HasMaxLength(256).IsRequired();
        builder.Property(entry => entry.Before).HasColumnType("jsonb");
        builder.Property(entry => entry.After).HasColumnType("jsonb");
        builder.Property(entry => entry.Metadata).HasColumnType("jsonb").IsRequired();

        builder.HasIndex(entry => new { entry.UserId, entry.CreatedAt }).IsDescending(false, true);
        builder.HasIndex(entry => entry.Resource);
        builder.HasIndex(entry => entry.TurnId);

        builder.HasOne<User>()
            .WithMany()
            .HasForeignKey(entry => entry.UserId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>Maps <see cref="TurnMetric"/>.</summary>
public sealed class TurnMetricConfiguration : IEntityTypeConfiguration<TurnMetric>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<TurnMetric> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("turn_metrics");
        builder.HasKey(metric => metric.Id);

        builder.Property(metric => metric.Modality).HasMaxLength(32).IsRequired();
        builder.Property(metric => metric.TotalCostUsd).HasPrecision(10, 6);

        // One rollup per user, bucket and modality. The worker recomputes a
        // bucket in place, so this uniqueness is what makes that an upsert
        // rather than an append that would double-count.
        builder.HasIndex(metric => new { metric.UserId, metric.Bucket, metric.Modality }).IsUnique();
        builder.HasIndex(metric => metric.Bucket);

        builder.HasOne<User>()
            .WithMany()
            .HasForeignKey(metric => metric.UserId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}
