namespace WarehouseManagement.Common;

public static class ErrorCodes
{
    public const string ValidationError = "VALIDATION_ERROR";
    public const string InvalidState = "INVALID_STATE";
    public const string IssueAlreadyExists = "ISSUE_ALREADY_EXISTS";
    public const string InsufficientStock = "INSUFFICIENT_STOCK";
    public const string SkuAlreadyExists = "SKU_ALREADY_EXISTS";
    public const string UsernameAlreadyExists = "USERNAME_ALREADY_EXISTS";
    public const string LastManager = "LAST_MANAGER";
    public const string RequestKeyReused = "REQUEST_KEY_REUSED";
    public const string PreconditionRequired = "PRECONDITION_REQUIRED";
    public const string VersionConflict = "VERSION_CONFLICT";
    public const string StocktakeStale = "STOCKTAKE_STALE";
    public const string BelowReserved = "BELOW_RESERVED";
    public const string ReportChanged = "REPORT_CHANGED";
}
