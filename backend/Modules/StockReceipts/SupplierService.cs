using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Common;
using WarehouseManagement.Data;

namespace WarehouseManagement.Modules.StockReceipts;

/// <summary>Danh mục nhà cung cấp cho thủ kho và quản lý.</summary>
public sealed class SupplierService(WarehouseDbContext db)
{
    public async Task<List<SupplierDto>> ListAsync(string? query, CancellationToken ct)
    {
        var suppliers = db.Set<Supplier>().AsNoTracking();
        if (!string.IsNullOrWhiteSpace(query))
        {
            var q = query.Trim().ToLower();
            suppliers = suppliers.Where(s => s.Name.ToLower().Contains(q) || s.ContactName.ToLower().Contains(q));
        }
        return (await suppliers.OrderBy(s => s.Name).ThenBy(s => s.Id).ToListAsync(ct)).Select(ToDto).ToList();
    }

    public async Task<SupplierDto> CreateAsync(SaveSupplierRequest body, CancellationToken ct)
    {
        var supplier = new Supplier { IsActive = body.IsActive ?? true };
        Apply(supplier, body);
        db.Add(supplier);
        await db.SaveChangesAsync(ct);
        return ToDto(supplier);
    }

    public async Task<SupplierDto> UpdateAsync(long id, SaveSupplierRequest body, CancellationToken ct)
    {
        var supplier = await db.Set<Supplier>().FindAsync([id], ct)
            ?? throw new ApiException(404, "Không tìm thấy nhà cung cấp.");
        Apply(supplier, body);
        supplier.IsActive = body.IsActive ?? supplier.IsActive;
        await db.SaveChangesAsync(ct);
        return ToDto(supplier);
    }

    static void Apply(Supplier supplier, SaveSupplierRequest body)
    {
        var name = body.Name?.Trim() ?? "";
        var contact = body.ContactName?.Trim() ?? "";
        var phone = string.IsNullOrWhiteSpace(body.Phone) ? null : body.Phone.Trim();
        var address = string.IsNullOrWhiteSpace(body.Address) ? null : body.Address.Trim();
        if (name.Length is 0 or > 120) throw new ApiException(400, "Tên nhà cung cấp không được trống và tối đa 120 ký tự.");
        if (contact.Length is 0 or > 120) throw new ApiException(400, "Người liên hệ không được trống và tối đa 120 ký tự.");
        if (phone?.Length > 20) throw new ApiException(400, "Số điện thoại tối đa 20 ký tự.");
        if (address?.Length > 250) throw new ApiException(400, "Địa chỉ tối đa 250 ký tự.");
        (supplier.Name, supplier.ContactName, supplier.Phone, supplier.Address) = (name, contact, phone, address);
    }

    static SupplierDto ToDto(Supplier s) =>
        new(s.Id, $"NCC-{s.Id:D4}", s.Name, s.ContactName, s.Phone, s.Address, s.IsActive);
}
