using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using MindOs.Service.Domain.Common;

namespace MindOs.Service.Infrastructure.Persistence.Converters;

/// <summary>
/// Stores an enum as its <c>UPPER_SNAKE_CASE</c> wire name.
/// </summary>
/// <remarks>
/// <para>
/// Applied to every enum in the domain assembly by one convention in
/// <see cref="MindOsDbContext.ConfigureConventions"/>, so no entity
/// configuration mentions an enum conversion and a new enum needs no wiring.
/// </para>
/// <para>
/// Text rather than a native PostgreSQL enum type. A native enum is a little
/// smaller and validates at the database, but every one of the thirty-two would
/// have to be registered on the data source and created by a migration, and
/// adding a member to a PostgreSQL enum cannot run inside a transaction.
/// Storing the name costs a few bytes per row, makes the column readable in
/// plain SQL, and matches the JSON contract exactly.
/// </para>
/// </remarks>
/// <typeparam name="TEnum">The enum type.</typeparam>
public sealed class EnumWireConverter<TEnum> : ValueConverter<TEnum, string>
    where TEnum : struct, Enum
{
    /// <summary>Initialises the converter.</summary>
    public EnumWireConverter()
        : base(
            value => EnumWireFormat.ToWire(value),
            name => EnumWireFormat.FromWire<TEnum>(name))
    {
    }
}
