using System.Text.Json;
using System.Text.Json.Serialization;
using WarehouseManagement.Common;

namespace WarehouseManagement.Modules.StockIssues;

public record PreparedLineDto(string Sku, int PreparedQuantity);

public record CreateStockIssueRequest(bool PreparedInFull, List<PreparedLineDto>? Lines, Guid? ClientRequestId);

public record ReviewStockIssueRequest(string? Reason);

public record IssuedLineDto(string Sku, int IssuedQuantity);

public record CompleteStockIssueRequest(
    bool DeliveredInFull,
    bool SignedReceipt,
    string? ConditionNote,
    string? Notes,
    [property: JsonConverter(typeof(OffsetTimeConverter))] DateTimeOffset? LeftAt,
    List<IssuedLineDto>? Lines);

public record StockIssueLineDto(string Sku, string Name, string Unit, int ApprovedQuantity, int IssuedQuantity);

public record StockIssueDto(
    long Id,
    string Code,
    long RequestId,
    string RequestCode,
    DateTimeOffset? RequestReviewedAt,
    string Department,
    string Receiver,
    string Purpose,
    DateTimeOffset CreatedAt,
    long CreatedById,
    string Status,
    long Version,
    long? ApprovedById,
    DateTimeOffset? ApprovedAt,
    List<StockIssueLineDto> Lines,
    bool SignedReceipt,
    string? ConditionNote,
    string? Notes,
    DateTimeOffset? LeftAt,
    long? HandedOverById,
    DateTimeOffset? CompletedAt,
    string? RejectionReason) : IVersioned;

public sealed class OffsetTimeConverter : JsonConverter<DateTimeOffset>
{
    public override DateTimeOffset Read(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options)
    {
        if (reader.TokenType == JsonTokenType.String && reader.TryGetDateTimeOffset(out var time))
        {
            var value = reader.GetString()!;
            if (value.EndsWith('Z') || (value.Length >= 6 && value[^6] is '+' or '-' && value[^3] == ':'))
                return time;
        }
        throw new JsonException("Thời điểm phải có múi giờ ISO 8601, ví dụ 2030-06-15T09:30:00+07:00.");
    }

    public override void Write(Utf8JsonWriter writer, DateTimeOffset value, JsonSerializerOptions options) =>
        writer.WriteStringValue(value);
}
