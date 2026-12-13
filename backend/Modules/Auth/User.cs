namespace WarehouseManagement.Modules.Auth;

/// <summary>Người dùng không có hồ sơ con là người yêu cầu (TPT, mục 3.1).</summary>
public class User
{
    public long Id { get; set; }
    public string Username { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public string FullName { get; set; } = "";
    public string Department { get; set; } = "";
    public string? Phone { get; set; }
    public bool IsActive { get; set; } = true;

    /// <summary>So với claim ver của JWT, tăng khi đăng xuất, khóa hoặc đổi quyền.</summary>
    public int AuthVersion { get; set; }

    public UserRole GetRole() => this switch
    {
        WarehouseManager => UserRole.MANAGER,
        WarehouseClerk => UserRole.CLERK,
        _ => UserRole.REQUESTER,
    };
}
