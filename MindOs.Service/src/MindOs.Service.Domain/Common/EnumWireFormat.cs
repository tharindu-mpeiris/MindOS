using System.Collections.Concurrent;
using System.Reflection;
using System.Text;

namespace MindOs.Service.Domain.Common;

/// <summary>
/// Translates enum members to and from the <c>UPPER_SNAKE_CASE</c> names used
/// by the HTTP contract and stored in the database.
/// </summary>
/// <remarks>
/// <para>
/// One implementation, used by both the EF Core value converter and the JSON
/// converter. If these diverged, a value could round-trip through the API and
/// be written to the database under a different name.
/// </para>
/// <para>
/// The derived name is the C# identifier split on capital letters and
/// upper-cased; <see cref="WireNameAttribute"/> overrides it where that would
/// not match the established contract. A parity test asserts the full set
/// against the names the legacy schema used, so a rename cannot quietly change
/// the wire format.
/// </para>
/// </remarks>
public static class EnumWireFormat
{
    private static readonly ConcurrentDictionary<Type, FrozenMaps> Cache = new();

    /// <summary>Returns the wire name for an enum value.</summary>
    /// <typeparam name="TEnum">The enum type.</typeparam>
    /// <param name="value">The value.</param>
    /// <returns>The wire name.</returns>
    /// <exception cref="ArgumentOutOfRangeException">
    /// The value is not a declared member.
    /// </exception>
    public static string ToWire<TEnum>(TEnum value)
        where TEnum : struct, Enum
    {
        var maps = GetMaps(typeof(TEnum));

        return maps.ToWire.TryGetValue(Convert.ToInt64(value, provider: null), out var name)
            ? name
            : throw new ArgumentOutOfRangeException(
                nameof(value),
                value,
                $"'{value}' is not a declared member of {typeof(TEnum).Name}.");
    }

    /// <summary>Parses a wire name back to its enum value.</summary>
    /// <typeparam name="TEnum">The enum type.</typeparam>
    /// <param name="wireName">The wire name.</param>
    /// <returns>The value.</returns>
    /// <exception cref="ArgumentOutOfRangeException">
    /// The name matches no declared member.
    /// </exception>
    public static TEnum FromWire<TEnum>(string wireName)
        where TEnum : struct, Enum
    {
        if (!TryFromWire<TEnum>(wireName, out var value))
        {
            throw new ArgumentOutOfRangeException(
                nameof(wireName),
                wireName,
                $"'{wireName}' is not a known {typeof(TEnum).Name}.");
        }

        return value;
    }

    /// <summary>Attempts to parse a wire name back to its enum value.</summary>
    /// <typeparam name="TEnum">The enum type.</typeparam>
    /// <param name="wireName">The wire name.</param>
    /// <param name="value">The parsed value on success.</param>
    /// <returns><see langword="true"/> when the name was recognised.</returns>
    public static bool TryFromWire<TEnum>(string? wireName, out TEnum value)
        where TEnum : struct, Enum
    {
        value = default;

        if (string.IsNullOrEmpty(wireName))
        {
            return false;
        }

        var maps = GetMaps(typeof(TEnum));

        if (!maps.FromWire.TryGetValue(wireName, out var numeric))
        {
            return false;
        }

        value = (TEnum)Enum.ToObject(typeof(TEnum), numeric);
        return true;
    }

    /// <summary>
    /// Returns every wire name declared by an enum, in declaration order.
    /// </summary>
    /// <remarks>Used by the parity test and to emit OpenAPI enum schemas.</remarks>
    /// <param name="enumType">The enum type.</param>
    /// <returns>The wire names.</returns>
    public static IReadOnlyList<string> GetWireNames(Type enumType) =>
        GetMaps(enumType).Declared;

    private static FrozenMaps GetMaps(Type enumType) =>
        Cache.GetOrAdd(enumType, static type =>
        {
            var toWire = new Dictionary<long, string>();
            var fromWire = new Dictionary<string, long>(StringComparer.Ordinal);
            var declared = new List<string>();

            foreach (var field in type.GetFields(BindingFlags.Public | BindingFlags.Static))
            {
                var name = field.GetCustomAttribute<WireNameAttribute>()?.Name
                           ?? Derive(field.Name);

                var numeric = Convert.ToInt64(field.GetRawConstantValue(), provider: null);

                toWire[numeric] = name;
                fromWire[name] = numeric;
                declared.Add(name);
            }

            return new FrozenMaps(toWire, fromWire, declared);
        });

    private static string Derive(string identifier)
    {
        var builder = new StringBuilder(identifier.Length + 4);

        for (var i = 0; i < identifier.Length; i++)
        {
            var current = identifier[i];

            // Insert a separator at the start of each new word: an upper-case
            // letter that follows a lower-case one or a digit. Testing the
            // previous character rather than the current one is what keeps
            // runs of capitals together, so an acronym stays one word.
            if (i > 0 && char.IsUpper(current) && !char.IsUpper(identifier[i - 1]))
            {
                builder.Append('_');
            }

            builder.Append(char.ToUpperInvariant(current));
        }

        return builder.ToString();
    }

    private sealed record FrozenMaps(
        Dictionary<long, string> ToWire,
        Dictionary<string, long> FromWire,
        List<string> Declared);
}
