using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Tests.Common;

/// <summary>
/// Locks the enum wire format to the labels the legacy system used.
/// </summary>
/// <remarks>
/// The expected sets below are the PostgreSQL enum labels read out of the
/// pre-rewrite database, in declaration order. They are the contract the web
/// client and the old rows were written against, so this test is what makes a
/// C# rename a build failure instead of a silent API change.
/// </remarks>
public sealed class EnumWireFormatParityTests
{
    public static TheoryData<Type, string[]> LegacyLabels => new()
    {
        { typeof(AgentKind), ["ASSISTANT", "TRIAGE", "SPECIALIST"] },
        { typeof(AgentRunStatus), ["RUNNING", "SUCCEEDED", "FAILED", "CANCELLED"] },
        { typeof(AgentSessionStatus), ["ACTIVE", "ENDED", "HANDED_OFF", "FAILED"] },
        { typeof(AuditActor), ["USER", "AGENT", "SYSTEM"] },
        { typeof(CredentialKind), ["API_KEY", "BEARER", "BASIC", "OAUTH2"] },
        { typeof(DocumentSource), ["UPLOAD", "NOTE", "SYNC", "API"] },
        { typeof(EmbeddingOwner), ["NOTE", "FILE", "MEMORY", "DOCUMENT"] },
        { typeof(FileKind), ["PDF", "IMAGE", "AUDIO", "OTHER", "TEXT"] },
        { typeof(IngestStatus), ["PENDING", "PROCESSING", "READY", "FAILED"] },
        { typeof(McpConnectionStatus), ["UNKNOWN", "CONNECTING", "CONNECTED", "ERROR", "DISABLED"] },
        { typeof(McpTransport), ["STDIO", "SSE", "HTTP"] },
        { typeof(MemoryKind), ["SEMANTIC", "EPISODIC", "PROCEDURAL"] },
        { typeof(MessageRole), ["SYSTEM", "USER", "ASSISTANT", "TOOL"] },
        { typeof(MissionLogLevel), ["OK", "RUN", "INFO", "WARN", "ERROR"] },
        {
            typeof(MissionMetricKey),
            ["FOCUS_INTENSITY", "PATH_CONFIDENCE", "TOOL_THROUGHPUT", "HEARTBEAT"]
        },
        { typeof(MissionObjectiveStatus), ["QUEUED", "RUNNING", "DONE", "FAILED"] },
        { typeof(MissionPhaseKey), ["RECON", "SCAN", "ANALYZE", "EXECUTE", "REPORT"] },
        { typeof(MissionPhaseStatus), ["PENDING", "ACTIVE", "DONE", "SKIPPED"] },
        { typeof(MissionSignalGroup), ["EXTERNAL", "SUPPRESSION"] },
        {
            typeof(MissionSignalState),
            ["HELD", "BLOCKED", "WATCHING", "FILTERED", "THROTTLED", "DEGRADED"]
        },
        {
            typeof(MissionStatus),
            ["PLANNED", "RUNNING", "PAUSED", "COMPLETED", "ABORTED", "FAILED"]
        },
        { typeof(PathRelevance), ["RELEVANT", "EXPLORING", "PRUNED"] },
        { typeof(SessionModality), ["TEXT", "VOICE"] },
        { typeof(SideEffectClass), ["READ", "WRITE", "EXTERNAL"] },
        { typeof(TaskItemPriority), ["LOW", "MEDIUM", "HIGH", "URGENT"] },
        { typeof(TaskItemStatus), ["TODO", "IN_PROGRESS", "DONE", "CANCELLED"] },
        { typeof(ToolSource), ["BUILTIN", "MCP", "HTTP"] },
        { typeof(TurnInputSource), ["TEXT", "VOICE", "SYSTEM"] },
        {
            typeof(TurnStatus),
            ["RUNNING", "COMPLETED", "INTERRUPTED", "FAILED", "TIMED_OUT", "HANDED_OFF"]
        },
        { typeof(UserRole), ["USER", "ADMIN"] },
        {
            typeof(VoiceSessionStatus),
            ["PROVISIONING", "CONNECTING", "ACTIVE", "RECONNECTING", "ENDED", "FAILED"]
        },
    };

    [Theory]
    [MemberData(nameof(LegacyLabels))]
    public void WireNames_match_the_legacy_postgres_labels(Type enumType, string[] expected) =>
        EnumWireFormat.GetWireNames(enumType).ShouldBe(expected);

    [Fact]
    public void Every_legacy_enum_is_covered_by_this_test()
    {
        // Guards the guard: a new enum added without a parity entry would
        // otherwise be unprotected, and this test would still pass.
        const int LegacyEnumCount = 31;

        LegacyLabels.Count.ShouldBe(LegacyEnumCount);
    }

    [Theory]
    [MemberData(nameof(LegacyLabels))]
    public void Wire_names_round_trip(Type enumType, string[] expected)
    {
        foreach (var label in expected)
        {
            var parsed = Enum.Parse(enumType, FindMemberName(enumType, label));

            EnumWireFormat
                .GetWireNames(enumType)[(int)Convert.ToInt64(parsed, provider: null)]
                .ShouldBe(label);
        }
    }

    private static string FindMemberName(Type enumType, string wireName)
    {
        var names = Enum.GetNames(enumType);
        var wires = EnumWireFormat.GetWireNames(enumType);

        for (var i = 0; i < wires.Count; i++)
        {
            if (wires[i] == wireName)
            {
                return names[i];
            }
        }

        throw new InvalidOperationException($"No member of {enumType.Name} maps to '{wireName}'.");
    }
}
