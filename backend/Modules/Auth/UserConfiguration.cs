using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace WarehouseManagement.Modules.Auth;

public class UserConfiguration : IEntityTypeConfiguration<User>
{
    public void Configure(EntityTypeBuilder<User> builder)
    {
        // Mục 3.1: TPT, mỗi lớp người dùng một bảng.
        builder.UseTptMappingStrategy().ToTable("users");

        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasColumnName("id").UseIdentityByDefaultColumn();
        builder.Property(x => x.Username).HasColumnName("username").HasMaxLength(50);
        builder.HasIndex(x => x.Username).IsUnique();
        builder.Property(x => x.PasswordHash).HasColumnName("password_hash");
        builder.Property(x => x.FullName).HasColumnName("full_name").HasMaxLength(120);
        builder.Property(x => x.Department).HasColumnName("department").HasMaxLength(120);
        builder.Property(x => x.Phone).HasColumnName("phone").HasMaxLength(20);
        builder.Property(x => x.IsActive).HasColumnName("is_active").HasDefaultValue(true);
        builder.Property(x => x.AuthVersion).HasColumnName("auth_version").HasDefaultValue(0);
    }
}
