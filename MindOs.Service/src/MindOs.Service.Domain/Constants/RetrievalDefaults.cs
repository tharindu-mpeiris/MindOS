namespace MindOs.Service.Domain.Constants;

/// <summary>
/// Retrieval and embedding constants that are part of the domain rather than
/// deployment configuration.
/// </summary>
/// <remarks>
/// These are here, not in <c>appsettings.json</c>, because changing them
/// invalidates stored data rather than just altering behaviour: a different
/// chunk size makes existing chunks incomparable, and a different dimension
/// makes every stored vector unreadable. Anything safe to change per
/// environment belongs in configuration instead.
/// </remarks>
public static class RetrievalDefaults
{
    /// <summary>
    /// Width of the pgvector column, and therefore of every stored embedding.
    /// </summary>
    /// <remarks>
    /// Must equal the <c>embeddings.embedding</c> column width and the
    /// dimension the configured embedding model emits. Changing it requires a
    /// migration and a full re-embed; the legacy codebase carried a stale 1536
    /// here for some time after moving to 768, which nothing read but which
    /// would have silently written vectors of the wrong width.
    /// </remarks>
    public const int EmbeddingDimensions = 768;

    /// <summary>Target characters per chunk when splitting a document.</summary>
    public const int ChunkSize = 1000;

    /// <summary>
    /// Characters of overlap between consecutive chunks, so a passage split
    /// across a boundary is still retrievable from one side of it.
    /// </summary>
    public const int ChunkOverlap = 200;

    /// <summary>Default number of nearest neighbours a similarity search returns.</summary>
    public const int DefaultTopK = 8;
}
