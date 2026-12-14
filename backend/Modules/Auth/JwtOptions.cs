using Microsoft.IdentityModel.Tokens;

namespace WarehouseManagement.Modules.Auth;

public sealed class JwtOptions(IConfiguration configuration)
{
    public string Issuer { get; } = Required(configuration, "Jwt:Issuer");
    public string Audience { get; } = Required(configuration, "Jwt:Audience");
    public SymmetricSecurityKey SigningKey { get; } = ReadKey(configuration);
    public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(15);

    static string Required(IConfiguration configuration, string name) =>
        !string.IsNullOrWhiteSpace(configuration[name]) ? configuration[name]! :
            throw new InvalidOperationException($"Thiếu cấu hình {name}.");

    static SymmetricSecurityKey ReadKey(IConfiguration configuration)
    {
        var bytes = Convert.FromBase64String(Required(configuration, "Jwt:SigningKeyBase64"));
        if (bytes.Length < 32)
            throw new InvalidOperationException("Khóa ký JWT cần ít nhất 32 byte sau khi giải mã Base64.");
        return new SymmetricSecurityKey(bytes);
    }
}
