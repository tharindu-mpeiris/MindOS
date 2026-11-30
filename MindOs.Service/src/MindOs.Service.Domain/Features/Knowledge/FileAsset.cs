using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Knowledge;

/// <summary>
/// An uploaded file and the state of its text extraction.
/// </summary>
/// <remarks>
/// Named <c>FileAsset</c> rather than <c>File</c> to avoid colliding with
/// <see cref="System.IO.File"/>. The table is still <c>files</c>.
/// </remarks>
public sealed class FileAsset : AggregateRoot<Guid>, IAuditableEntity
{
    private FileAsset(
        Guid id,
        Guid userId,
        string filename,
        string mimeType,
        int size,
        string storageKey,
        FileKind kind,
        string? checksum)
        : base(id)
    {
        UserId = userId;
        Filename = filename;
        MimeType = mimeType;
        Size = size;
        StorageKey = storageKey;
        Kind = kind;
        Checksum = checksum;
        Status = IngestStatus.Pending;
        Metadata = "{}";
    }

    /// <summary>For EF Core materialisation only.</summary>
    private FileAsset()
    {
        Filename = string.Empty;
        MimeType = string.Empty;
        StorageKey = string.Empty;
        Metadata = "{}";
    }

    /// <summary>The owning user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Original filename as uploaded.</summary>
    public string Filename { get; private set; }

    /// <summary>Declared content type.</summary>
    public string MimeType { get; private set; }

    /// <summary>Size in bytes.</summary>
    public int Size { get; private set; }

    /// <summary>
    /// Where the bytes live, as a key in the configured storage driver.
    /// </summary>
    /// <remarks>
    /// A key rather than a path or URL, so switching between local disk and S3
    /// is a driver change and not a data migration.
    /// </remarks>
    public string StorageKey { get; private set; }

    /// <summary>Broad classification, derived from the content type.</summary>
    public FileKind Kind { get; private set; }

    /// <summary>Progress of text extraction.</summary>
    public IngestStatus Status { get; private set; }

    /// <summary>Extracted text, once extraction has succeeded.</summary>
    public string? ExtractedText { get; private set; }

    /// <summary>
    /// Content hash, used to recognise a re-upload of the same bytes.
    /// </summary>
    public string? Checksum { get; private set; }

    /// <summary>Free-form metadata document, stored as JSONB.</summary>
    public string Metadata { get; private set; }

    /// <inheritdoc />
    public DateTimeOffset CreatedAt { get; set; }

    /// <inheritdoc />
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Records an upload.</summary>
    /// <param name="userId">The owning user.</param>
    /// <param name="filename">Original filename.</param>
    /// <param name="mimeType">Declared content type.</param>
    /// <param name="size">Size in bytes.</param>
    /// <param name="storageKey">Storage key.</param>
    /// <param name="checksum">Content hash, if computed.</param>
    /// <returns>The file.</returns>
    public static FileAsset Create(
        Guid userId,
        string filename,
        string mimeType,
        int size,
        string storageKey,
        string? checksum) =>
        new(
            Guid.CreateVersion7(),
            userId,
            filename,
            mimeType,
            size,
            storageKey,
            ClassifyKind(mimeType),
            checksum);

    /// <summary>
    /// Maps a content type to a <see cref="FileKind"/>.
    /// </summary>
    /// <remarks>
    /// Prefix matching on the media type, so <c>image/png</c> and
    /// <c>image/svg+xml</c> classify together without enumerating subtypes.
    /// </remarks>
    /// <param name="mimeType">The declared content type.</param>
    /// <returns>The classification.</returns>
    public static FileKind ClassifyKind(string mimeType)
    {
        if (string.IsNullOrWhiteSpace(mimeType))
        {
            return FileKind.Other;
        }

        if (mimeType.Equals("application/pdf", StringComparison.OrdinalIgnoreCase))
        {
            return FileKind.Pdf;
        }

        if (mimeType.StartsWith("image/", StringComparison.OrdinalIgnoreCase))
        {
            return FileKind.Image;
        }

        if (mimeType.StartsWith("audio/", StringComparison.OrdinalIgnoreCase))
        {
            return FileKind.Audio;
        }

        if (mimeType.StartsWith("text/", StringComparison.OrdinalIgnoreCase)
            || mimeType.Equals("application/json", StringComparison.OrdinalIgnoreCase))
        {
            return FileKind.Text;
        }

        return FileKind.Other;
    }

    /// <summary>Marks extraction as started.</summary>
    public void MarkProcessing() => Status = IngestStatus.Processing;

    /// <summary>Records successfully extracted text.</summary>
    /// <param name="extractedText">The text.</param>
    public void MarkReady(string? extractedText)
    {
        ExtractedText = extractedText;
        Status = IngestStatus.Ready;
    }

    /// <summary>Marks extraction as failed.</summary>
    public void MarkFailed() => Status = IngestStatus.Failed;
}
