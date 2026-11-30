using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Knowledge;

/// <summary>
/// Text admitted to the retrieval corpus, and the state of its chunking.
/// </summary>
/// <remarks>
/// Distinct from <see cref="FileAsset"/>, which is the uploaded bytes. One file
/// yields one document; a note promoted to the corpus yields one too. Keeping
/// them apart is what lets text arrive from a source that has no file at all.
/// </remarks>
public sealed class Document : AggregateRoot<Guid>, IAuditableEntity
{
    private Document(
        Guid id,
        Guid userId,
        Guid? fileId,
        string title,
        DocumentSource source,
        string? sourceUri,
        string content,
        string contentHash,
        IReadOnlyList<string> tags)
        : base(id)
    {
        UserId = userId;
        FileId = fileId;
        Title = title;
        Source = source;
        SourceUri = sourceUri;
        Content = content;
        ContentHash = contentHash;
        Tags = tags;
        Status = IngestStatus.Pending;
        Metadata = "{}";
    }

    /// <summary>For EF Core materialisation only.</summary>
    private Document()
    {
        Title = string.Empty;
        Content = string.Empty;
        ContentHash = string.Empty;
        Tags = [];
        Metadata = "{}";
    }

    /// <summary>The owning user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>The uploaded file this came from, if any.</summary>
    public Guid? FileId { get; private set; }

    /// <summary>Document title.</summary>
    public string Title { get; private set; }

    /// <summary>How the document entered the corpus.</summary>
    public DocumentSource Source { get; private set; }

    /// <summary>Where it came from, when the source has a locator.</summary>
    public string? SourceUri { get; private set; }

    /// <summary>The full text.</summary>
    public string Content { get; private set; }

    /// <summary>
    /// Hash of <see cref="Content"/>, used to skip re-embedding unchanged text.
    /// </summary>
    /// <remarks>
    /// Re-ingesting the same document is the common case — a sync that runs on
    /// a schedule, or a file the user uploads twice. Comparing the hash avoids
    /// paying for embeddings that would be identical.
    /// </remarks>
    public string ContentHash { get; private set; }

    /// <summary>How many chunks the document was split into.</summary>
    public int ChunkCount { get; private set; }

    /// <summary>Progress of the chunk-and-embed pipeline.</summary>
    public IngestStatus Status { get; private set; }

    /// <summary>Free-form labels, stored as a PostgreSQL text array.</summary>
    public IReadOnlyList<string> Tags { get; private set; }

    /// <summary>Free-form metadata document, stored as JSONB.</summary>
    public string Metadata { get; private set; }

    /// <inheritdoc />
    public DateTimeOffset CreatedAt { get; set; }

    /// <inheritdoc />
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Admits text to the corpus.</summary>
    /// <param name="userId">The owning user.</param>
    /// <param name="title">Title.</param>
    /// <param name="source">How it arrived.</param>
    /// <param name="content">The full text.</param>
    /// <param name="contentHash">Hash of the text.</param>
    /// <param name="fileId">Originating file, if any.</param>
    /// <param name="sourceUri">Source locator, if any.</param>
    /// <param name="tags">Labels.</param>
    /// <returns>The document, or a validation failure.</returns>
    public static Result<Document> Create(
        Guid userId,
        string title,
        DocumentSource source,
        string content,
        string contentHash,
        Guid? fileId,
        string? sourceUri,
        IReadOnlyList<string>? tags)
    {
        if (string.IsNullOrWhiteSpace(content))
        {
            return Result.Failure<Document>(
                DomainError.Validation("document.content_required", "A document needs text to index."));
        }

        return Result.Success(new Document(
            Guid.CreateVersion7(),
            userId,
            fileId,
            string.IsNullOrWhiteSpace(title) ? "Untitled" : title.Trim(),
            source,
            sourceUri,
            content,
            contentHash,
            tags ?? []));
    }

    /// <summary>Whether the stored text differs from what was just supplied.</summary>
    /// <param name="candidateHash">Hash of the incoming text.</param>
    /// <returns><see langword="true"/> when re-embedding is needed.</returns>
    public bool HasChanged(string candidateHash) =>
        !string.Equals(ContentHash, candidateHash, StringComparison.Ordinal);

    /// <summary>Marks chunking as started.</summary>
    public void MarkProcessing() => Status = IngestStatus.Processing;

    /// <summary>Records a completed chunk-and-embed pass.</summary>
    /// <param name="chunkCount">How many chunks were produced.</param>
    public void MarkReady(int chunkCount)
    {
        ChunkCount = chunkCount;
        Status = IngestStatus.Ready;
    }

    /// <summary>Marks ingestion as failed.</summary>
    public void MarkFailed() => Status = IngestStatus.Failed;

    /// <summary>Replaces the text, resetting the pipeline.</summary>
    /// <param name="content">The new text.</param>
    /// <param name="contentHash">Hash of the new text.</param>
    public void ReplaceContent(string content, string contentHash)
    {
        Content = content;
        ContentHash = contentHash;
        ChunkCount = 0;
        Status = IngestStatus.Pending;
    }
}
