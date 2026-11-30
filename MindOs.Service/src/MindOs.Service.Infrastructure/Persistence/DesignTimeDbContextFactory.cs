using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace MindOs.Service.Infrastructure.Persistence;

/// <summary>
/// Builds a context for the EF Core command-line tools.
/// </summary>
/// <remarks>
/// <para>
/// <c>dotnet ef</c> needs a context without starting the web host. Doing it
/// here rather than letting the tools boot <c>Program.cs</c> means a migration
/// can be generated without Redis, the OAuth providers or a signing key being
/// configured — none of which a schema change has any use for.
/// </para>
/// <para>
/// The connection string comes from <c>MINDOS_DESIGN_CONNECTION</c> when set,
/// so the same command works against any database; the fallback is the local
/// Docker instance.
/// </para>
/// </remarks>
public sealed class DesignTimeDbContextFactory : IDesignTimeDbContextFactory<MindOsDbContext>
{
    private const string ConnectionVariable = "MINDOS_DESIGN_CONNECTION";

    private const string LocalFallback =
        "Host=localhost;Port=5432;Database=mindos_service;Username=mindos;Password=mindos_dev_password";

    /// <inheritdoc />
    public MindOsDbContext CreateDbContext(string[] args)
    {
        var connectionString =
            Environment.GetEnvironmentVariable(ConnectionVariable) ?? LocalFallback;

        var options = new DbContextOptionsBuilder<MindOsDbContext>()
            .UseNpgsql(connectionString, npgsql => npgsql.UseVector())
            .UseSnakeCaseNamingConvention()
            .Options;

        return new MindOsDbContext(options);
    }
}
