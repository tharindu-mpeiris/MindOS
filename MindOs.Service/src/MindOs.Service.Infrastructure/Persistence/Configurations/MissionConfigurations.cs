using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using MindOs.Service.Domain.Features.Identity;
using MindOs.Service.Domain.Features.Missions;

namespace MindOs.Service.Infrastructure.Persistence.Configurations;

/// <summary>Maps <see cref="Mission"/> and the entities it owns.</summary>
public sealed class MissionConfiguration : IEntityTypeConfiguration<Mission>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<Mission> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("missions");
        builder.HasKey(mission => mission.Id);

        builder.Property(mission => mission.Title).HasMaxLength(200).IsRequired();
        builder.Property(mission => mission.Directive).HasMaxLength(600).IsRequired();
        builder.Property(mission => mission.Scope).HasMaxLength(300).IsRequired();
        builder.Property(mission => mission.Accent).HasMaxLength(7).IsRequired();
        builder.Property(mission => mission.Status).HasMaxLength(32).IsRequired();
        builder.Property(mission => mission.Metadata).HasColumnType("jsonb").IsRequired();

        // The HUD asks for "the running mission for this user" on every
        // connect, which is what this index serves.
        builder.HasIndex(mission => new { mission.UserId, mission.Status });
        builder.HasIndex(mission => new { mission.UserId, mission.StartedAt }).IsDescending(false, true);

        builder.HasOne<User>()
            .WithMany()
            .HasForeignKey(mission => mission.UserId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasMany(mission => mission.Phases)
            .WithOne()
            .HasForeignKey(phase => phase.MissionId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasMany(mission => mission.Signals)
            .WithOne()
            .HasForeignKey(signal => signal.MissionId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasMany(mission => mission.PathNodes)
            .WithOne()
            .HasForeignKey(node => node.MissionId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasMany(mission => mission.PathEdges)
            .WithOne()
            .HasForeignKey(edge => edge.MissionId)
            .OnDelete(DeleteBehavior.Cascade);

        // Backing fields, not the read-only properties: the collections are
        // exposed as IReadOnlyList so callers cannot add to them directly, and
        // EF has to be told to go round the front door.
        foreach (var navigation in new[]
                 {
                     nameof(Mission.Phases),
                     nameof(Mission.Signals),
                     nameof(Mission.PathNodes),
                     nameof(Mission.PathEdges),
                 })
        {
            builder.Metadata.FindNavigation(navigation)!
                .SetPropertyAccessMode(PropertyAccessMode.Field);
        }
    }

}

/// <summary>Maps <see cref="MissionPhase"/>.</summary>
public sealed class MissionPhaseConfiguration : IEntityTypeConfiguration<MissionPhase>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<MissionPhase> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("mission_phases");
        builder.HasKey(phase => phase.Id);

        builder.Property(phase => phase.Key).HasMaxLength(32).IsRequired();
        builder.Property(phase => phase.Label).HasMaxLength(32).IsRequired();
        builder.Property(phase => phase.Title).HasMaxLength(200).IsRequired();
        builder.Property(phase => phase.Status).HasMaxLength(32).IsRequired();

        builder.HasIndex(phase => new { phase.MissionId, phase.Ordinal }).IsUnique();

        builder.HasMany(phase => phase.Objectives)
            .WithOne()
            .HasForeignKey(objective => objective.PhaseId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.Metadata.FindNavigation(nameof(MissionPhase.Objectives))!
            .SetPropertyAccessMode(PropertyAccessMode.Field);
    }
}

/// <summary>Maps <see cref="MissionObjective"/>.</summary>
public sealed class MissionObjectiveConfiguration : IEntityTypeConfiguration<MissionObjective>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<MissionObjective> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("mission_objectives");
        builder.HasKey(objective => objective.Id);

        builder.Property(objective => objective.Label).HasMaxLength(200).IsRequired();
        builder.Property(objective => objective.Status).HasMaxLength(32).IsRequired();

        builder.HasIndex(objective => objective.MissionId);
        builder.HasIndex(objective => new { objective.PhaseId, objective.Ordinal }).IsUnique();
    }
}

/// <summary>Maps <see cref="MissionSignal"/>.</summary>
public sealed class MissionSignalConfiguration : IEntityTypeConfiguration<MissionSignal>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<MissionSignal> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("mission_signals");
        builder.HasKey(signal => signal.Id);

        builder.Property(signal => signal.Key).HasMaxLength(60).IsRequired();
        builder.Property(signal => signal.Label).HasMaxLength(120).IsRequired();
        builder.Property(signal => signal.Group).HasMaxLength(32).IsRequired();
        builder.Property(signal => signal.State).HasMaxLength(32).IsRequired();

        // Setting a signal is an upsert keyed on (mission, key), so the pair
        // has to be unique for that to mean anything.
        builder.HasIndex(signal => new { signal.MissionId, signal.Key }).IsUnique();
    }
}

/// <summary>Maps <see cref="MissionPathNode"/>.</summary>
public sealed class MissionPathNodeConfiguration : IEntityTypeConfiguration<MissionPathNode>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<MissionPathNode> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("mission_path_nodes");
        builder.HasKey(node => node.Id);

        builder.Property(node => node.Label).HasMaxLength(200).IsRequired();
        builder.Property(node => node.Relevance).HasMaxLength(32).IsRequired();

        // The point is a value object; it still maps to two plain columns.
        builder.ComplexProperty(node => node.Position, position =>
        {
            position.Property(point => point.X).HasColumnName("x");
            position.Property(point => point.Y).HasColumnName("y");
        });

        builder.HasIndex(node => node.MissionId);
    }
}

/// <summary>Maps <see cref="MissionPathEdge"/>.</summary>
public sealed class MissionPathEdgeConfiguration : IEntityTypeConfiguration<MissionPathEdge>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<MissionPathEdge> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("mission_path_edges");
        builder.HasKey(edge => edge.Id);

        builder.Property(edge => edge.Relevance).HasMaxLength(32).IsRequired();

        builder.HasIndex(edge => edge.MissionId);

        // No foreign key to the nodes. An edge is written in the same batch as
        // the nodes it joins, and a constraint would force the writer to order
        // the inserts; the graph is rebuilt wholesale rather than patched, so
        // a dangling edge is not a state this reaches.
        builder.HasIndex(edge => new { edge.SourceId, edge.TargetId });
    }
}

/// <summary>Maps <see cref="MissionEvent"/>.</summary>
public sealed class MissionEventConfiguration : IEntityTypeConfiguration<MissionEvent>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<MissionEvent> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("mission_events");
        builder.HasKey(missionEvent => missionEvent.Id);

        builder.Property(missionEvent => missionEvent.Level).HasMaxLength(32).IsRequired();
        builder.Property(missionEvent => missionEvent.Tag)
            .HasMaxLength(MissionEvent.MaxTagLength)
            .IsRequired();
        builder.Property(missionEvent => missionEvent.Text)
            .HasMaxLength(MissionEvent.MaxTextLength)
            .IsRequired();

        // The terminal reads the newest lines first, which is the only way
        // this table is ever queried.
        builder.HasIndex(missionEvent => new { missionEvent.MissionId, missionEvent.OccurredAt })
            .IsDescending(false, true);

        builder.HasOne<Mission>()
            .WithMany()
            .HasForeignKey(missionEvent => missionEvent.MissionId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>Maps <see cref="MissionMetricSample"/>.</summary>
public sealed class MissionMetricSampleConfiguration : IEntityTypeConfiguration<MissionMetricSample>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<MissionMetricSample> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("mission_metric_samples");
        builder.HasKey(sample => sample.Id);

        builder.Property(sample => sample.Key).HasMaxLength(32).IsRequired();

        // Sparklines read a trailing window per gauge, so the key is part of
        // the index rather than a filter applied after it.
        builder.HasIndex(sample => new { sample.MissionId, sample.Key, sample.CapturedAt })
            .IsDescending(false, false, true);

        builder.HasOne<Mission>()
            .WithMany()
            .HasForeignKey(sample => sample.MissionId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}
