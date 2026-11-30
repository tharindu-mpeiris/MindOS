using System.Text.Json;
using System.Text.Json.Serialization;
using MindOs.Service.Domain.Common;

namespace MindOs.Service.Api.Serialization;

/// <summary>
/// Serialises every enum as its <c>UPPER_SNAKE_CASE</c> wire name.
/// </summary>
/// <remarks>
/// <para>
/// Without this, System.Text.Json writes enums as integers and the client would
/// receive <c>2</c> where the contract says <c>RUNNING</c>. The built-in
/// <see cref="JsonStringEnumConverter"/> is not enough either: it writes the
/// C# identifier, which is PascalCase here.
/// </para>
/// <para>
/// Shares <see cref="EnumWireFormat"/> with the EF Core value converter, so a
/// value cannot round-trip through the API under one name and into the database
/// under another.
/// </para>
/// </remarks>
public sealed class EnumWireJsonConverter : JsonConverterFactory
{
    /// <inheritdoc />
    public override bool CanConvert(Type typeToConvert)
    {
        ArgumentNullException.ThrowIfNull(typeToConvert);

        return typeToConvert.IsEnum;
    }

    /// <inheritdoc />
    public override JsonConverter CreateConverter(Type typeToConvert, JsonSerializerOptions options)
    {
        ArgumentNullException.ThrowIfNull(typeToConvert);

        var converterType = typeof(WireNameConverter<>).MakeGenericType(typeToConvert);

        return (JsonConverter)Activator.CreateInstance(converterType)!;
    }

    private sealed class WireNameConverter<TEnum> : JsonConverter<TEnum>
        where TEnum : struct, Enum
    {
        public override TEnum Read(
            ref Utf8JsonReader reader,
            Type typeToConvert,
            JsonSerializerOptions options)
        {
            // Numbers are accepted on the way in as well as names. A client
            // that sends the ordinal is wrong but recoverable, and refusing it
            // would turn a cosmetic mistake into a failed request.
            if (reader.TokenType == JsonTokenType.Number && reader.TryGetInt32(out var ordinal))
            {
                return (TEnum)Enum.ToObject(typeof(TEnum), ordinal);
            }

            var name = reader.GetString();

            if (EnumWireFormat.TryFromWire<TEnum>(name, out var value))
            {
                return value;
            }

            throw new JsonException($"'{name}' is not a valid {typeof(TEnum).Name}.");
        }

        public override void Write(Utf8JsonWriter writer, TEnum value, JsonSerializerOptions options)
        {
            ArgumentNullException.ThrowIfNull(writer);

            writer.WriteStringValue(EnumWireFormat.ToWire(value));
        }

        /// <summary>
        /// Writes an enum used as a dictionary key, such as the metric metadata
        /// map, under the same name.
        /// </summary>
        public override void WriteAsPropertyName(
            Utf8JsonWriter writer,
            TEnum value,
            JsonSerializerOptions options)
        {
            ArgumentNullException.ThrowIfNull(writer);

            writer.WritePropertyName(EnumWireFormat.ToWire(value));
        }

        /// <inheritdoc />
        public override TEnum ReadAsPropertyName(
            ref Utf8JsonReader reader,
            Type typeToConvert,
            JsonSerializerOptions options) =>
            EnumWireFormat.FromWire<TEnum>(reader.GetString() ?? string.Empty);
    }
}
