using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using MindOs.Service.Domain.Features.Identity;

namespace MindOs.Service.Infrastructure.Persistence.Configurations;

/// <summary>Maps <see cref="User"/> and the entities it owns.</summary>
public sealed class UserConfiguration : IEntityTypeConfiguration<User>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<User> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("users");
        builder.HasKey(user => user.Id);

        // The value object is stored as a plain string. Normalisation is the
        // domain's job, so the column just needs to be unique.
        builder.Property(user => user.Email)
            .HasConversion(email => email.Value, value => Email.Create(value).Value)
            .HasMaxLength(Email.MaxLength)
            .IsRequired();

        builder.HasIndex(user => user.Email).IsUnique();

        builder.Property(user => user.Name).HasMaxLength(200);
        builder.Property(user => user.Image).HasMaxLength(2048);
        builder.Property(user => user.Role).HasMaxLength(32).IsRequired();

        builder.HasOne(user => user.Settings)
            .WithOne()
            .HasForeignKey<UserSettings>(settings => settings.UserId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.Metadata
            .FindNavigation(nameof(User.Settings))!
            .SetPropertyAccessMode(PropertyAccessMode.Field);

        builder.HasMany(user => user.Accounts)
            .WithOne()
            .HasForeignKey(account => account.UserId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.Metadata
            .FindNavigation(nameof(User.Accounts))!
            .SetPropertyAccessMode(PropertyAccessMode.Field);
    }
}

/// <summary>Maps <see cref="UserAccount"/>.</summary>
public sealed class UserAccountConfiguration : IEntityTypeConfiguration<UserAccount>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<UserAccount> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("user_accounts");
        builder.HasKey(account => account.Id);

        builder.Property(account => account.Provider).HasMaxLength(32).IsRequired();
        builder.Property(account => account.ExternalId).HasMaxLength(256).IsRequired();
        builder.Property(account => account.Scope).HasMaxLength(1024);

        // One account per provider subject, globally. Without this, a second
        // sign-in that failed to find the existing link would create a
        // duplicate user for the same Google identity.
        builder.HasIndex(account => new { account.Provider, account.ExternalId }).IsUnique();
        builder.HasIndex(account => account.UserId);
    }
}

/// <summary>Maps <see cref="UserSettings"/>.</summary>
public sealed class UserSettingsConfiguration : IEntityTypeConfiguration<UserSettings>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<UserSettings> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("user_settings");
        builder.HasKey(settings => settings.Id);

        builder.Property(settings => settings.Theme).HasMaxLength(16).IsRequired();
        builder.Property(settings => settings.Locale).HasMaxLength(16).IsRequired();
        builder.Property(settings => settings.ChatModel).HasMaxLength(128).IsRequired();
        builder.Property(settings => settings.Preferences).HasColumnType("jsonb").IsRequired();

        builder.HasIndex(settings => settings.UserId).IsUnique();
    }
}

/// <summary>Maps <see cref="UserSession"/>.</summary>
public sealed class UserSessionConfiguration : IEntityTypeConfiguration<UserSession>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<UserSession> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("user_sessions");
        builder.HasKey(session => session.Id);

        builder.Property(session => session.RefreshTokenHash).HasMaxLength(64).IsRequired();
        builder.Property(session => session.PreviousRefreshTokenHash).HasMaxLength(64);
        builder.Property(session => session.IpAddress).HasMaxLength(64);
        builder.Property(session => session.UserAgent).HasMaxLength(512);
        builder.Property(session => session.RevocationReason).HasMaxLength(32);

        // Refresh is the hottest write path in the system and looks a session
        // up by token hash alone, so that index carries the load.
        builder.HasIndex(session => session.RefreshTokenHash).IsUnique();

        // Replay detection matches the previous hash too, so it needs its own
        // index; not unique, because every unrotated session leaves it null.
        builder.HasIndex(session => session.PreviousRefreshTokenHash)
            .HasFilter("previous_refresh_token_hash IS NOT NULL");
        builder.HasIndex(session => new { session.UserId, session.LastSeenAt })
            .IsDescending(false, true);

        builder.HasOne<User>()
            .WithMany()
            .HasForeignKey(session => session.UserId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>Maps <see cref="VerificationToken"/>.</summary>
public sealed class VerificationTokenConfiguration : IEntityTypeConfiguration<VerificationToken>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<VerificationToken> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("verification_tokens");
        builder.HasKey(token => token.Id);

        builder.Property(token => token.Identifier).HasMaxLength(Email.MaxLength).IsRequired();
        builder.Property(token => token.ValueHash).HasMaxLength(64).IsRequired();

        builder.HasIndex(token => token.ValueHash).IsUnique();
        builder.HasIndex(token => token.Identifier);

        // Lets the cleanup job find expired tokens without scanning the table.
        builder.HasIndex(token => token.ExpiresAt);
    }
}
