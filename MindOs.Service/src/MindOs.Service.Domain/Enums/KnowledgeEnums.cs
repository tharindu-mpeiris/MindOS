namespace MindOs.Service.Domain.Enums;

/// <summary>Broad classification of an uploaded file.</summary>
public enum FileKind
{
    /// <summary>A PDF document.</summary>
    Pdf = 0,

    /// <summary>A raster or vector image.</summary>
    Image = 1,

    /// <summary>An audio recording.</summary>
    Audio = 2,

    /// <summary>Anything not covered by the other members.</summary>
    Other = 3,

    /// <summary>Plain or marked-up text.</summary>
    Text = 4,
}

/// <summary>How a document entered the system.</summary>
public enum DocumentSource
{
    /// <summary>Uploaded by the user.</summary>
    Upload = 0,

    /// <summary>Promoted from a note.</summary>
    Note = 1,

    /// <summary>Pulled in by a background sync.</summary>
    Sync = 2,

    /// <summary>Submitted through the API.</summary>
    Api = 3,
}

/// <summary>Progress of the chunk-and-embed pipeline for one document.</summary>
public enum IngestStatus
{
    /// <summary>Accepted, not yet started.</summary>
    Pending = 0,

    /// <summary>Being chunked or embedded.</summary>
    Processing = 1,

    /// <summary>Embedded and searchable.</summary>
    Ready = 2,

    /// <summary>Ingestion failed.</summary>
    Failed = 3,
}

/// <summary>
/// Which kind of record an embedding belongs to.
/// </summary>
/// <remarks>
/// Embeddings are stored in one table with a discriminated owner rather than a
/// vector column per table, so similarity search spans every content type in a
/// single query.
/// </remarks>
public enum EmbeddingOwner
{
    /// <summary>A note.</summary>
    Note = 0,

    /// <summary>An uploaded file.</summary>
    File = 1,

    /// <summary>A memory.</summary>
    Memory = 2,

    /// <summary>An ingested document chunk.</summary>
    Document = 3,
}

/// <summary>Category of a long-term memory.</summary>
public enum MemoryKind
{
    /// <summary>A fact about the user or their world.</summary>
    Semantic = 0,

    /// <summary>A record of something that happened.</summary>
    Episodic = 1,

    /// <summary>A learned way of doing something.</summary>
    Procedural = 2,
}

/// <summary>Author of a chat message.</summary>
public enum MessageRole
{
    /// <summary>Platform instruction, not shown as conversation.</summary>
    System = 0,

    /// <summary>The user.</summary>
    User = 1,

    /// <summary>The model.</summary>
    Assistant = 2,

    /// <summary>A tool result fed back to the model.</summary>
    Tool = 3,
}
