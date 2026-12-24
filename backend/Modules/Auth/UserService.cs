using System.Data;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.Inventory;

namespace WarehouseManagement.Modules.Auth;

/// <summary>UC01: tài khoản, hồ sơ vai trò và mật khẩu.</summary>
public sealed partial class UserService(WarehouseDbContext db, PasswordHasher<User> hasher, StockService stock)
{
    public Task<PageDto<UserDto>> ListAsync(string? query, string? role, bool? isActive, Paging paging, CancellationToken ct)
    {
        var users = Search(query);
        if (role is not null)
            users = ReadRole(role) switch
            {
                UserRole.MANAGER => users.Where(u => u is WarehouseManager),
                UserRole.CLERK => users.Where(u => u is WarehouseClerk),
                _ => users.Where(u => !(u is WarehouseManager) && !(u is WarehouseClerk)),
            };
        if (isActive is not null) users = users.Where(u => u.IsActive == isActive);
        return paging.ReadAsync(users.OrderBy(u => u.Username), UserDto.From, ct);
    }

    /// <summary>Người yêu cầu đang hoạt động, để thủ kho chọn khi lập hộ BM02.</summary>
    public Task<List<RequesterDto>> ListRequestersAsync(string? query, CancellationToken ct) =>
        Search(query).Where(u => u.IsActive && !(u is WarehouseManager) && !(u is WarehouseClerk))
            .OrderBy(u => u.FullName).ThenBy(u => u.Id)
            .Select(u => new RequesterDto(u.Id, u.FullName, u.Department)).ToListAsync(ct);

    public async Task<UserDto> GetAsync(long id, CancellationToken ct) => UserDto.From(await FindAsync(id, ct));

    public async Task<UserDto> CreateAsync(SaveUserRequest body, long actorId, CancellationToken ct)
    {
        var user = Read(body);
        user.PasswordHash = hasher.HashPassword(user, ReadPassword(body.InitialPassword));
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        db.Add(user);
        await SaveAsync(user.Username, ct);
        var created = UserDto.From(user);
        Audit("CREATE", actorId, null, null, created);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return created;
    }

    /// <summary>
    /// Quản lý đầu tiên của một CSDL mới, tự đứng tên trong nhật ký và mở sổ. Có tài khoản rồi thì lệnh không còn dùng được.
    /// </summary>
    public async Task<UserDto> BootstrapManagerAsync(IConfiguration settings, CancellationToken ct)
    {
        var user = Read(new SaveUserRequest(settings["Username"], settings["FullName"], nameof(UserRole.MANAGER), "Kho", null,
            new RoleProfile(null, null, "Quản lý kho", 0), null));
        user.PasswordHash = hasher.HashPassword(user, ReadPassword(settings["Password"]));
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        await db.Database.ExecuteSqlAsync($"LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE", ct);
        if (await db.Set<User>().AnyAsync(ct))
            throw new ApiException(409, "CSDL đã có tài khoản nên không tạo quản lý đầu tiên nữa. Hãy dùng trang quản lý tài khoản.");
        db.Add(user);
        await db.SaveChangesAsync(ct);
        var created = UserDto.From(user);
        Audit("BOOTSTRAP", user.Id, null, null, created);
        await db.SaveChangesAsync(ct);
        stock.OpenLedger(user.Id, await db.Set<Item>().ToListAsync(ct));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return created;
    }

    public async Task<UserDto> UpdateAsync(long id, SaveUserRequest body, long actorId, CancellationToken ct)
    {
        var next = Read(body);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var user = await LockAsync(id, ct);
        if (next is not WarehouseManager) await KeepAnotherManagerAsync(user, ct);

        var before = UserDto.From(user);
        (next.Id, next.PasswordHash, next.IsActive, next.AuthVersion) = (user.Id, user.PasswordHash, user.IsActive, user.AuthVersion);
        db.Entry(user).CurrentValues.SetValues(next);
        var after = UserDto.From(next);
        Audit("UPDATE", actorId, null, before, after);
        await SaveAsync(next.Username, ct);
        if (after.Role != before.Role) await ReplaceProfileAsync(next, ct);
        await tx.CommitAsync(ct);
        return after;
    }

    public async Task<UserDto> SetActiveAsync(long id, UserStatusRequest body, long actorId, CancellationToken ct)
    {
        var active = body.IsActive ?? throw BadRequest("Cần chọn khóa hoặc mở tài khoản.");
        var reason = body.Reason?.Trim() ?? "";
        if (reason.Length is 0 or > 250) throw BadRequest("Lý do không được trống và tối đa 250 ký tự.");

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var user = await LockAsync(id, ct);
        var before = UserDto.From(user);
        if (user.IsActive == active) return before;
        if (!active) await KeepAnotherManagerAsync(user, ct);

        user.IsActive = active; // trigger revoke_on_active_change tăng auth_version, mọi phiên cũ hết hiệu lực
        var after = UserDto.From(user);
        Audit(active ? "UNLOCK" : "LOCK", actorId, reason, before, after);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return after;
    }

    public async Task ChangePasswordAsync(long id, ChangePasswordRequest body, CancellationToken ct)
    {
        var password = ReadPassword(body.NewPassword);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        await db.Database.ExecuteSqlAsync($"SELECT id FROM users WHERE id = {id} FOR UPDATE", ct);
        var user = await FindAsync(id, ct);
        if (string.IsNullOrEmpty(body.CurrentPassword) ||
            hasher.VerifyHashedPassword(user, user.PasswordHash, body.CurrentPassword) == PasswordVerificationResult.Failed)
            throw BadRequest("Mật khẩu hiện tại không đúng.");
        if (password == body.CurrentPassword) throw BadRequest("Mật khẩu mới phải khác mật khẩu hiện tại.");

        user.PasswordHash = hasher.HashPassword(user, password);
        user.AuthVersion++;
        var account = UserDto.From(user);
        Audit("CHANGE_PASSWORD", id, null, account, account);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    IQueryable<User> Search(string? query)
    {
        var users = db.Set<User>().AsNoTracking();
        if (string.IsNullOrWhiteSpace(query)) return users;
        var q = query.Trim().ToLower();
        return users.Where(u => u.Username.ToLower().Contains(q) || u.FullName.ToLower().Contains(q) || u.Department.ToLower().Contains(q));
    }

    async Task<User> FindAsync(long id, CancellationToken ct) =>
        await db.Set<User>().SingleOrDefaultAsync(u => u.Id == id, ct) ?? throw new ApiException(404, "Không tìm thấy tài khoản.");

    /// <summary>Khóa cả các quản lý để hai lần khóa hoặc đổi vai trò cùng lúc không làm mất người quản trị cuối cùng.</summary>
    async Task<User> LockAsync(long id, CancellationToken ct)
    {
        await db.Database.ExecuteSqlAsync(
            $"SELECT id FROM users WHERE id = {id} OR id IN (SELECT id FROM warehouse_managers) ORDER BY id FOR UPDATE", ct);
        return await FindAsync(id, ct);
    }

    async Task KeepAnotherManagerAsync(User user, CancellationToken ct)
    {
        if (user is WarehouseManager { IsActive: true } && !await db.Set<WarehouseManager>().AnyAsync(m => m.IsActive && m.Id != user.Id, ct))
            throw new ApiException(409, "Cần giữ ít nhất một quản lý kho đang hoạt động.", ErrorCodes.LastManager);
    }

    /// <summary>EF không đổi được lớp của một thực thể TPT nên thay hồ sơ con bằng SQL. Trigger check_warehouse_profile tăng auth_version.</summary>
    async Task ReplaceProfileAsync(User next, CancellationToken ct)
    {
        await db.Database.ExecuteSqlAsync($"DELETE FROM warehouse_clerks WHERE id = {next.Id}", ct);
        await db.Database.ExecuteSqlAsync($"DELETE FROM warehouse_managers WHERE id = {next.Id}", ct);
        if (next is WarehouseClerk clerk)
            await db.Database.ExecuteSqlAsync($"INSERT INTO warehouse_clerks (id, area, shift) VALUES ({clerk.Id}, {clerk.Area}, {clerk.Shift})", ct);
        if (next is WarehouseManager manager)
            await db.Database.ExecuteSqlAsync($"INSERT INTO warehouse_managers (id, approval_level, approval_limit) VALUES ({manager.Id}, {manager.ApprovalLevel}, {manager.ApprovalLimit})", ct);
    }

    async Task SaveAsync(string username, CancellationToken ct)
    {
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException e) when (e.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            throw new ApiException(409, $"Tên đăng nhập {username} đã tồn tại.", ErrorCodes.UsernameAlreadyExists);
        }
    }

    void Audit(string action, long actorId, string? reason, UserDto? before, UserDto after) => db.Add(AuditEvent.For(
        "USER", after.Id, action, actorId, StatusOf(before), StatusOf(after), reason, before, after));

    static string? StatusOf(UserDto? user) => user is null ? null : user.IsActive ? "ACTIVE" : "LOCKED";

    static User Read(SaveUserRequest body)
    {
        var username = body.Username?.Trim() ?? "";
        if (!UsernamePattern().IsMatch(username))
            throw BadRequest("Tên đăng nhập gồm 1–50 chữ không dấu, số hoặc các dấu . _ -");
        var phone = string.IsNullOrWhiteSpace(body.Phone) ? null : body.Phone.Trim();
        if (phone?.Length > 20) throw BadRequest("Số điện thoại tối đa 20 ký tự.");

        var profile = body.RoleProfile;
        User user = ReadRole(body.Role) switch
        {
            UserRole.MANAGER => new WarehouseManager
            {
                ApprovalLevel = Required(profile?.ApprovalLevel, "Cấp duyệt", 50),
                ApprovalLimit = profile?.ApprovalLimit is >= 0 and var limit ? limit : throw BadRequest("Hạn mức duyệt phải là số nguyên không âm."),
            },
            UserRole.CLERK => new WarehouseClerk { Area = Required(profile?.Area, "Khu vực", 120), Shift = Required(profile?.Shift, "Ca làm việc", 50) },
            _ => new User(),
        };
        (user.Username, user.Phone) = (username, phone);
        (user.FullName, user.Department) = (Required(body.FullName, "Họ tên", 120), Required(body.Department, "Bộ phận", 120));
        return user;
    }

    static UserRole ReadRole(string? value) => value switch
    {
        nameof(UserRole.REQUESTER) => UserRole.REQUESTER,
        nameof(UserRole.CLERK) => UserRole.CLERK,
        nameof(UserRole.MANAGER) => UserRole.MANAGER,
        _ => throw BadRequest("Vai trò chỉ nhận REQUESTER, CLERK hoặc MANAGER."),
    };

    static string ReadPassword(string? value) => value?.Length is >= 8 and <= 128 && !string.IsNullOrWhiteSpace(value) ? value
        : throw BadRequest("Mật khẩu cần từ 8 đến 128 ký tự.");

    static string Required(string? value, string label, int max)
    {
        var text = value?.Trim() ?? "";
        return text.Length == 0 || text.Length > max ? throw BadRequest($"{label} không được trống và tối đa {max} ký tự.") : text;
    }

    [GeneratedRegex(@"\A[A-Za-z0-9._-]{1,50}\z")]
    private static partial Regex UsernamePattern();

    static ApiException BadRequest(string title) => new(400, title);
}
