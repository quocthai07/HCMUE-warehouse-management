using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace WarehouseManagement.Modules.StockReceipts;

/// <summary>Nhà cung cấp của BM04. Ngưng hợp tác bằng IsActive, không xóa để giữ lịch sử phiếu nhập.</summary>
public class Supplier
{
    public long Id { get; set; }
    public string Name { get; set; } = "";
    public string ContactName { get; set; } = "";
    public string? Phone { get; set; }
    public string? Address { get; set; }
    public bool IsActive { get; set; } = true;
}

public class SupplierConfiguration : IEntityTypeConfiguration<Supplier>
{
    public void Configure(EntityTypeBuilder<Supplier> builder)
    {
        builder.ToTable("suppliers");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasColumnName("id").UseIdentityByDefaultColumn();
        builder.Property(x => x.Name).HasColumnName("name").HasMaxLength(120);
        builder.Property(x => x.ContactName).HasColumnName("contact_name").HasMaxLength(120);
        builder.Property(x => x.Phone).HasColumnName("phone").HasMaxLength(20);
        builder.Property(x => x.Address).HasColumnName("address").HasMaxLength(250);
        builder.Property(x => x.IsActive).HasColumnName("is_active").HasDefaultValue(true);
    }
}
