using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Constants;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Knowledge;

/// <summary>
/// One embedded chunk of content, and the vector similarity search runs against.
/// </summary>
/// <remarks>
/// <para>
/// All embeddings share one table with a discriminated owner
/// (<see cref="OwnerType"/> plus <see cref="OwnerId"/>) rather than a vector
/// column per content table, so one query searches notes, files, memories and
/// documents together.
/// </para>
/// <para>
/// The typed foreign keys alongside the discriminator are not redundant: a
/// polymorphic <see cref="OwnerId"/> cannot carry a foreign-key constraint, so
/// without them deleting a note would leave its embeddings behind to be
/// retrieved forever. The discriminator is for querying; the typed keys are for
/// referential integrity and cascade delete. Exactly one is ever set, and
/// <see cref="Create"/> is what guarantees it matches
/// <see cref="OwnerType"/>.
/// </para>
/// <para>
/// The vector is modelled as <c>float[]</c>, not a provider type, so the domain
/// stays free of pgvector. The mapping to <c>vector(768)</c> lives in
/// Infrastructure.
/// </para>
/// </remarks>
public sealed class Embedding : AggregateRoot<Guid>
{
    private Embedding(
        Guid id,
        Guid userId,
        EmbeddingOwner ownerType,
        Guid ownerId,
        int chunkIndex,
        string content,
        float[] vector,
        int tokenCount,
        DateTimeOffset createdAt)
        : base(id)
    {
        UserId = userId;
        OwnerType = ownerType;
        OwnerId = ownerId;
        ChunkIndex = chunkIndex;
        Content = content;
        Vector = vector;
        TokenCount = tokenCount;
        Metadata = "{}";
        CreatedAt = createdAt;

        switch (ownerType)
        {
            case EmbeddingOwner.Note:
                NoteId = ownerId;
                break;
            case EmbeddingOwner.File:
                FileId = ownerId;
                break;
            case EmbeddingOwner.Memory:
                MemoryId = ownerId;
                break;
            case EmbeddingOwner.Document:
                DocumentId = ownerId;
                break;
            default:
                throw new ArgumentOutOfRangeException(nameof(ownerType), ownerType, "Unhandled embedding owner.");
        }
    }

    /// <summary>For EF Core materialisation only.</summary>
    private Embedding()
    {
        Content = string.Empty;
        Vector = [];
        Metadata = "{}";
    }

    /// <summary>The owning user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Which kind of record this chunk came from.</summary>
    public EmbeddingOwner OwnerType { get; private set; }

    /// <summary>The owning record's id.</summary>
    public Guid OwnerId { get; private set; }

    /// <summary>Position of this chunk within its owner, zero-based.</summary>
    public int ChunkIndex { get; private set; }

    /// <summary>The chunk text, kept so a hit can be shown without a second read.</summary>
    public string Content { get; private set; }

    /// <summary>
    /// The embedding, with exactly
    /// <see cref="RetrievalDefaults.EmbeddingDimensions"/> components.
    /// </summary>
    public float[] Vector { get; private set; }

    /// <summary>Tokens the chunk consumed, for cost accounting.</summary>
    public int TokenCount { get; private set; }

    /// <summary>Free-form metadata document, stored as JSONB.</summary>
    public string Metadata { get; private set; }

    /// <summary>When the chunk was embedded.</summary>
    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>Set when <see cref="OwnerType"/> is <see cref="EmbeddingOwner.Note"/>.</summary>
    public Guid? NoteId { get; private set; }

    /// <summary>Set when <see cref="OwnerType"/> is <see cref="EmbeddingOwner.File"/>.</summary>
    public Guid? FileId { get; private set; }

    /// <summary>Set when <see cref="OwnerType"/> is <see cref="EmbeddingOwner.Memory"/>.</summary>
    public Guid? MemoryId { get; private set; }

    /// <summary>Set when <see cref="OwnerType"/> is <see cref="EmbeddingOwner.Document"/>.</summary>
    public Guid? DocumentId { get; private set; }

    /// <summary>Embeds a chunk.</summary>
    /// <param name="userId">The owning user.</param>
    /// <param name="ownerType">Which kind of record it came from.</param>
    /// <param name="ownerId">The owning record.</param>
    /// <param name="chunkIndex">Position within the owner.</param>
    /// <param name="content">The chunk text.</param>
    /// <param name="vector">The embedding.</param>
    /// <param name="tokenCount">Tokens consumed.</param>
    /// <param name="now">Current instant.</param>
    /// <returns>The embedding, or a validation failure.</returns>
    public static Result<Embedding> Create(
        Guid userId,
        EmbeddingOwner ownerType,
        Guid ownerId,
        int chunkIndex,
        string content,
        float[] vector,
        int tokenCount,
        DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(vector);

        // Checked here rather than left to the database. A vector of the wrong
        // width is rejected by pgvector with an opaque error at insert time,
        // by which point the embedding has already been paid for.
        if (vector.Length != RetrievalDefaults.EmbeddingDimensions)
        {
            return Result.Failure<Embedding>(DomainError.Validation(
                "embedding.dimension_mismatch",
                $"An embedding must have {RetrievalDefaults.EmbeddingDimensions} dimensions, "
                + $"but this one has {vector.Length}."));
        }

        return Result.Success(new Embedding(
            Guid.CreateVersion7(),
            userId,
            ownerType,
            ownerId,
            chunkIndex,
            content,
            vector,
            tokenCount,
            now));
    }
}
