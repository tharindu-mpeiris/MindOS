using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using MindOs.Service.Domain.Constants;
using MindOs.Service.Domain.Features.Identity;
using MindOs.Service.Domain.Features.Knowledge;
using MindOs.Service.Domain.Features.Memories;
using Pgvector;

namespace MindOs.Service.Infrastructure.Persistence.Configurations;

/// <summary>Maps <see cref="Note"/>.</summary>
public sealed class NoteConfiguration : IEntityTypeConfiguration<Note>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<Note> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("notes");
        builder.HasKey(note => note.Id);

        builder.Property(note => note.Title).HasMaxLength(300).IsRequired();
        builder.Property(note => note.Content).IsRequired();

        // text[] rather than a join table. Tags are read with the note, never
        // queried independently, and PostgreSQL arrays index with GIN when
        // they need to be.
        builder.Property(note => note.Tags).HasColumnType("text[]").IsRequired();

        builder.HasIndex(note => new { note.UserId, note.IsArchived });
        builder.HasIndex(note => new { note.UserId, note.UpdatedAt }).IsDescending(false, true);

        builder.HasOne<User>()
            .WithMany()
            .HasForeignKey(note => note.UserId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>Maps <see cref="FileAsset"/>.</summary>
public sealed class FileAssetConfiguration : IEntityTypeConfiguration<FileAsset>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<FileAsset> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("files");
        builder.HasKey(file => file.Id);

        builder.Property(file => file.Filename).HasMaxLength(512).IsRequired();
        builder.Property(file => file.MimeType).HasMaxLength(128).IsRequired();
        builder.Property(file => file.StorageKey).HasMaxLength(1024).IsRequired();
        builder.Property(file => file.Checksum).HasMaxLength(64);
        builder.Property(file => file.Kind).HasMaxLength(32).IsRequired();
        builder.Property(file => file.Status).HasMaxLength(32).IsRequired();
        builder.Property(file => file.Metadata).HasColumnType("jsonb").IsRequired();

        builder.HasIndex(file => new { file.UserId, file.Status });

        // Recognises a re-upload of bytes already held, so the same PDF is not
        // extracted and embedded twice.
        builder.HasIndex(file => new { file.UserId, file.Checksum });

        builder.HasOne<User>()
            .WithMany()
            .HasForeignKey(file => file.UserId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>Maps <see cref="Document"/>.</summary>
public sealed class DocumentConfiguration : IEntityTypeConfiguration<Document>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<Document> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("documents");
        builder.HasKey(document => document.Id);

        builder.Property(document => document.Title).HasMaxLength(500).IsRequired();
        builder.Property(document => document.Source).HasMaxLength(32).IsRequired();
        builder.Property(document => document.SourceUri).HasMaxLength(2048);
        builder.Property(document => document.Content).IsRequired();
        builder.Property(document => document.ContentHash).HasMaxLength(64).IsRequired();
        builder.Property(document => document.Status).HasMaxLength(32).IsRequired();
        builder.Property(document => document.Tags).HasColumnType("text[]").IsRequired();
        builder.Property(document => document.Metadata).HasColumnType("jsonb").IsRequired();

        builder.HasIndex(document => new { document.UserId, document.Status });
        builder.HasIndex(document => new { document.UserId, document.ContentHash });

        builder.HasOne<User>()
            .WithMany()
            .HasForeignKey(document => document.UserId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasOne<FileAsset>()
            .WithMany()
            .HasForeignKey(document => document.FileId)
            .OnDelete(DeleteBehavior.SetNull);
    }
}

/// <summary>Maps <see cref="Embedding"/> and its pgvector column.</summary>
public sealed class EmbeddingConfiguration : IEntityTypeConfiguration<Embedding>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<Embedding> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.ToTable("embeddings");
        builder.HasKey(embedding => embedding.Id);

        builder.Property(embedding => embedding.OwnerType).HasMaxLength(32).IsRequired();
        builder.Property(embedding => embedding.Content).IsRequired();
        builder.Property(embedding => embedding.Metadata).HasColumnType("jsonb").IsRequired();

        // The domain holds a float[]; pgvector wants its own type. Converting
        // here is what keeps the provider out of the domain assembly.
        builder.Property(embedding => embedding.Vector)
            .HasColumnType($"vector({RetrievalDefaults.EmbeddingDimensions})")
            .HasConversion(
                vector => new Vector(vector),
                stored => stored.ToArray());

        builder.HasIndex(embedding => new { embedding.UserId, embedding.OwnerType });
        builder.HasIndex(embedding => new { embedding.OwnerType, embedding.OwnerId });

        // HNSW over cosine distance. Chosen over IVFFlat because it needs no
        // training pass and stays accurate as rows are added one at a time,
        // which is how embeddings arrive here — a document at a time rather
        // than in a bulk load.
        builder.HasIndex(embedding => embedding.Vector)
            .HasMethod("hnsw")
            .HasOperators("vector_cosine_ops");

        builder.HasOne<User>()
            .WithMany()
            .HasForeignKey(embedding => embedding.UserId)
            .OnDelete(DeleteBehavior.Cascade);

        // The typed keys exist so that deleting the owner deletes its
        // embeddings; the polymorphic OwnerId cannot carry a constraint.
        builder.HasOne<Note>()
            .WithMany()
            .HasForeignKey(embedding => embedding.NoteId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasOne<FileAsset>()
            .WithMany()
            .HasForeignKey(embedding => embedding.FileId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasOne<Memory>()
            .WithMany()
            .HasForeignKey(embedding => embedding.MemoryId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasOne<Document>()
            .WithMany()
            .HasForeignKey(embedding => embedding.DocumentId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}
