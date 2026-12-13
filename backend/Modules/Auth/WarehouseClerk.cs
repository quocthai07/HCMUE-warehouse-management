namespace WarehouseManagement.Modules.Auth;

public class WarehouseClerk : User
{
    public string Area { get; set; } = "";
    public string Shift { get; set; } = "";
}
