using Microsoft.EntityFrameworkCore;

namespace WarehouseManagement.Common;

public record PageDto<T>(List<T> Items, int Page, int PageSize, int Total);

/// <summary>Tham số page, pageSize của các danh sách.</summary>
public sealed record Paging(int? Page, int? PageSize)
{
    public Task<PageDto<TDto>> ReadAsync<T, TDto>(IQueryable<T> ordered, Func<T, TDto> map, CancellationToken ct) =>
        ReadAsync(ordered, EachRow(map), ct);

    async Task<PageDto<TDto>> ReadAsync<T, TDto>(IQueryable<T> ordered, Func<List<T>, Task<List<TDto>>> map, CancellationToken ct)
    {
        var (page, pageSize) = (Page ?? 1, PageSize ?? 20);
        if (page < 1 || pageSize is < 1 or > 100 || page > int.MaxValue / pageSize)
            throw new ApiException(400, "Trang bắt đầu từ 1, mỗi trang từ 1 đến 100 dòng.");
        var rows = await ordered.Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        return new PageDto<TDto>(await map(rows), page, pageSize, await ordered.CountAsync(ct));
    }

    /// <summary>API cũ trả cả danh sách dạng mảng khi không gửi tham số phân trang.</summary>
    public Task<object> ReadOrAllAsync<T, TDto>(IQueryable<T> ordered, Func<T, TDto> map, CancellationToken ct) =>
        ReadOrAllAsync(ordered, EachRow(map), ct);

    public async Task<object> ReadOrAllAsync<T, TDto>(IQueryable<T> ordered, Func<List<T>, Task<List<TDto>>> map, CancellationToken ct) =>
        Page is null && PageSize is null ? await map(await ordered.ToListAsync(ct)) : await ReadAsync(ordered, map, ct);

    static Func<List<T>, Task<List<TDto>>> EachRow<T, TDto>(Func<T, TDto> map) => rows => Task.FromResult(rows.ConvertAll(row => map(row)));
}
