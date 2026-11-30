using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using MindOs.Service.Domain.Features.Conversations;
using MindOs.Service.Domain.Features.Identity;
using MindOs.Service.Domain.Features.Memories;

namespace MindOs.Service.Infrastructure.Persistence.Configurations;

/// <summary>Maps <see cref="Chat"/>.</summary>
public sealed class ChatConfiguration : IEntityTypeConfiguration<Chat>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<Chat> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("chats");
        builder.HasKey(chat => chat.Id);

        builder.Property(chat => chat.Title).HasMaxLength(Chat.MaxTitleLength).IsRequired();
        builder.Property(chat => chat.Model).HasMaxLength(128).IsRequired();

        // The chat list is ordered by recency, which is the one query here.
        builder.HasIndex(chat => new { chat.UserId, chat.UpdatedAt }).IsDescending(false, true);

        builder.HasOne<User>()
            .WithMany()
            .HasForeignKey(chat => chat.UserId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>Maps <see cref="Message"/>.</summary>
public sealed class MessageConfiguration : IEntityTypeConfiguration<Message>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<Message> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("messages");
        builder.HasKey(message => message.Id);

        builder.Property(message => message.Role).HasMaxLength(32).IsRequired();
        builder.Property(message => message.Content).IsRequired();
        builder.Property(message => message.Metadata).HasColumnType("jsonb").IsRequired();

        // A transcript is read oldest-first, unlike every other log here.
        builder.HasIndex(message => new { message.ChatId, message.CreatedAt });
        builder.HasIndex(message => message.TurnId);

        builder.HasOne<Chat>()
            .WithMany()
            .HasForeignKey(message => message.ChatId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>Maps <see cref="Memory"/>.</summary>
public sealed class MemoryConfiguration : IEntityTypeConfiguration<Memory>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<Memory> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("memories");
        builder.HasKey(memory => memory.Id);

        builder.Property(memory => memory.Content).IsRequired();
        builder.Property(memory => memory.Kind).HasMaxLength(32).IsRequired();
        builder.Property(memory => memory.Source).HasMaxLength(500);
        builder.Property(memory => memory.Metadata).HasColumnType("jsonb").IsRequired();

        builder.HasIndex(memory => new { memory.UserId, memory.Kind });

        // Retrieval orders candidates by freshness before re-ranking, so this
        // index is what bounds how much of the table that pass reads.
        builder.HasIndex(memory => new { memory.UserId, memory.DecayScore })
            .IsDescending(false, true);

        builder.HasIndex(memory => memory.SourceTurnId);

        builder.HasOne<User>()
            .WithMany()
            .HasForeignKey(memory => memory.UserId)
            .OnDelete(DeleteBehavior.Cascade);

        // Self-reference for the supersession chain. Restrict, not cascade:
        // deleting a correction must not delete the history it corrected.
        builder.HasOne<Memory>()
            .WithMany()
            .HasForeignKey(memory => memory.SupersededById)
            .OnDelete(DeleteBehavior.Restrict);
    }
}
