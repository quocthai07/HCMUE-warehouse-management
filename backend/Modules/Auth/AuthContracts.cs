namespace WarehouseManagement.Modules.Auth;

public record LoginRequest(string? Username, string? Password);

public record AuthUser(long Id, string Username, string Role)
{
    public static AuthUser From(User user) => new(user.Id, user.Username, user.GetRole().ToString());
}

public record LoginResponse(string AccessToken, string TokenType, int ExpiresIn, AuthUser User);
