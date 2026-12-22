using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Data;

namespace WarehouseManagement.Common;

/// <summary>Có Version để trả ETag (xem <see cref="ApiErrors.HandleAsync"/>).</summary>
public interface IVersioned
{
    long Version { get; }
}

/// <summary>Phần chung của các phiếu BM02–BM05.</summary>
public interface IDocument : IVersioned
{
    long Id { get; }
    long CreatedById { get; }
    Guid? ClientRequestId { get; }
}

public static class Documents
{
    /// <summary>Gọi dưới khóa dòng, sau khi kiểm tra quyền và trước khi kiểm tra trạng thái.</summary>
    public static void RequireVersion(this IDocument document, string? ifMatch)
    {
        if (string.IsNullOrWhiteSpace(ifMatch))
            throw new ApiException(428, "Cần tải chi tiết phiếu và gửi kèm If-Match.", ErrorCodes.PreconditionRequired);
        if (ifMatch.Trim() != ETagOf(document))
            throw new ApiException(412, "Phiếu đã thay đổi, cần tải lại trước khi xử lý.", ErrorCodes.VersionConflict);
    }

    public static string ETagOf(IVersioned document) => $"\"{document.Version}\"";

    /// <summary>Dấu vết nội dung tạo phiếu, ghi trong nhật ký CREATE để nhận ra lần gửi lại.</summary>
    public static string Fingerprint(object content) =>
        Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(content)));

    /// <summary>ID phiếu đã tạo bằng khóa này, null nếu là lần đầu. Các lần gửi cùng khóa chờ nhau đến hết giao dịch.</summary>
    public static async Task<long?> FindCreatedAsync<T>(this WarehouseDbContext db, string entityType, long actorId, Guid? key,
        string fingerprint, CancellationToken ct) where T : class, IDocument
    {
        if (key is null || key == Guid.Empty) throw new ApiException(400, "Cần clientRequestId dạng UUID cho lần tạo phiếu.");
        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({$"{entityType}:{actorId}:{key}"}, 0))", ct);
        var id = await db.Set<T>().Where(d => d.CreatedById == actorId && d.ClientRequestId == key)
            .Select(d => (long?)d.Id).SingleOrDefaultAsync(ct);
        if (id is null) return null;

        var entityKey = id.ToString();
        var created = await db.Set<AuditEvent>().AsNoTracking()
            .SingleAsync(e => e.EntityType == entityType && e.EntityKey == entityKey && e.Action == "CREATE", ct);
        return created.AfterData?.RootElement.GetProperty("fingerprint").GetString() == fingerprint ? id
            : throw new ApiException(409, "Lần gửi trước đã tạo phiếu với nội dung khác. Hãy kiểm tra danh sách phiếu trước khi lập lại.", ErrorCodes.RequestKeyReused);
    }
}
