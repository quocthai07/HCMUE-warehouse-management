namespace WarehouseManagement.Modules.Auth;

public class WarehouseManager : User
{
    public string ApprovalLevel { get; set; } = "";
    public int ApprovalLimit { get; set; }
}
