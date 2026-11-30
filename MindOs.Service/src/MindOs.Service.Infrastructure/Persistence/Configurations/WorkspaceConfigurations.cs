using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using MindOs.Service.Domain.Features.Graph;
using MindOs.Service.Domain.Features.Identity;
using MindOs.Service.Domain.Features.Workspace;

namespace MindOs.Service.Infrastructure.Persistence.Configurations;

/// <summary>Maps <see cref="TaskItem"/>.</summary>
public sealed class TaskItemConfiguration : IEntityTypeConfiguration<TaskItem>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<TaskItem> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        // The table keeps its original name; only the CLR type was renamed to
        // avoid clashing with System.Threading.Tasks.Task.
        builder.ToTable("tasks");
        builder.HasKey(task => task.Id);

        builder.Property(task => task.Title).HasMaxLength(300).IsRequired();
        builder.Property(task => task.Status).HasMaxLength(32).IsRequired();
        builder.Property(task => task.Priority).HasMaxLength(32).IsRequired();
        builder.Property(task => task.Tags).HasColumnType("text[]").IsRequired();

        builder.HasIndex(task => new { task.UserId, task.Status });
        builder.HasIndex(task => new { task.UserId, task.DueAt });

        builder.HasOne<User>()
            .WithMany()
            .HasForeignKey(task => task.UserId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>Maps <see cref="CalendarEvent"/>.</summary>
public sealed class CalendarEventConfiguration : IEntityTypeConfiguration<CalendarEvent>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<CalendarEvent> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("calendar_events");
        builder.HasKey(calendarEvent => calendarEvent.Id);

        builder.Property(calendarEvent => calendarEvent.Title).HasMaxLength(300).IsRequired();
        builder.Property(calendarEvent => calendarEvent.Location).HasMaxLength(500);
        builder.Property(calendarEvent => calendarEvent.Color).HasMaxLength(32);
        builder.Property(calendarEvent => calendarEvent.Metadata).HasColumnType("jsonb").IsRequired();

        builder.HasIndex(calendarEvent => new { calendarEvent.UserId, calendarEvent.StartAt });

        builder.HasOne<User>()
            .WithMany()
            .HasForeignKey(calendarEvent => calendarEvent.UserId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>Maps <see cref="GraphNode"/>.</summary>
public sealed class GraphNodeConfiguration : IEntityTypeConfiguration<GraphNode>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<GraphNode> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("graph_nodes");
        builder.HasKey(node => node.Id);

        builder.Property(node => node.Label).HasMaxLength(300).IsRequired();
        builder.Property(node => node.Type).HasMaxLength(64).IsRequired();
        builder.Property(node => node.Data).HasColumnType("jsonb").IsRequired();

        builder.HasIndex(node => node.UserId);
        builder.HasIndex(node => new { node.UserId, node.Type });

        builder.HasOne<User>()
            .WithMany()
            .HasForeignKey(node => node.UserId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>Maps <see cref="GraphEdge"/>.</summary>
public sealed class GraphEdgeConfiguration : IEntityTypeConfiguration<GraphEdge>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<GraphEdge> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("graph_edges");
        builder.HasKey(edge => edge.Id);

        builder.Property(edge => edge.Relation).HasMaxLength(64).IsRequired();

        builder.HasIndex(edge => edge.UserId);

        // The graph is rendered whole, so both endpoints are traversed; one
        // index per direction avoids a sequential scan on the reverse lookup.
        builder.HasIndex(edge => edge.SourceId);
        builder.HasIndex(edge => edge.TargetId);

        builder.HasOne<User>()
            .WithMany()
            .HasForeignKey(edge => edge.UserId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasOne<GraphNode>()
            .WithMany()
            .HasForeignKey(edge => edge.SourceId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasOne<GraphNode>()
            .WithMany()
            .HasForeignKey(edge => edge.TargetId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}
