namespace WarehouseManagement.Common;

public class ApiException(int status, string title, string? code = null, object? items = null) : Exception(title)
{
    public string? Code { get; } = code ?? (status == 400 ? ErrorCodes.ValidationError : null);
    public object? Items { get; } = items;

    public IResult ToProblem()
    {
        var details = new Dictionary<string, object?>();
        if (Code is not null) details["code"] = Code;
        if (Items is not null) details["items"] = Items;
        return Results.Problem(statusCode: status, title: Message, extensions: details);
    }
}

public static class ApiErrors
{
    public static async ValueTask<object?> HandleAsync(EndpointFilterInvocationContext context,
        EndpointFilterDelegate next)
    {
        try
        {
            var result = await next(context);
            var value = result is IValueHttpResult wrapped ? wrapped.Value : result;
            if (value is IVersioned document) context.HttpContext.Response.Headers.ETag = Documents.ETagOf(document);
            return result;
        }
        catch (ApiException error)
        {
            return error.ToProblem();
        }
    }
}
