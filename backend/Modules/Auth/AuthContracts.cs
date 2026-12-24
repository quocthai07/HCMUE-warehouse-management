namespace WarehouseManagement.Modules.Auth;

public record LoginRequest(string? Username, string? Password);

public record ChangePasswordRequest(string? CurrentPassword, string? NewPassword);

public record AuthUser(long Id, string Username, string Role, string FullName)
{
    public static AuthUser From(User user) => new(user.Id, user.Username, user.GetRole().ToString(), user.FullName);
}

public record LoginResponse(string AccessToken, string TokenType, int ExpiresIn, AuthUser User);

/// <summary>Area, Shift của thủ kho; ApprovalLevel, ApprovalLimit của quản lý kho.</summary>
public record RoleProfile(string? Area, string? Shift, string? ApprovalLevel, int? ApprovalLimit);

/// <summary>InitialPassword chỉ dùng khi tạo.</summary>
public record SaveUserRequest(string? Username, string? FullName, string? Role, string? Department, string? Phone,
    RoleProfile? RoleProfile, string? InitialPassword);

public record UserStatusRequest(bool? IsActive, string? Reason);

public record RequesterDto(long Id, string FullName, string Department);

public record UserDto(long Id, string Username, string FullName, string Role, string Department, string? Phone,
    bool IsActive, RoleProfile? RoleProfile)
{
    public static UserDto From(User user) => new(user.Id, user.Username, user.FullName, user.GetRole().ToString(),
        user.Department, user.Phone, user.IsActive, user switch
        {
            WarehouseManager m => new RoleProfile(null, null, m.ApprovalLevel, m.ApprovalLimit),
            WarehouseClerk c => new RoleProfile(c.Area, c.Shift, null, null),
            _ => null,
        });
}
