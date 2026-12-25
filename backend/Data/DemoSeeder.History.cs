using System.Text.Json.Serialization;
using WarehouseManagement.Common;
using WarehouseManagement.Modules.Auth;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.StockIssues;
using WarehouseManagement.Modules.StockReceipts;
using WarehouseManagement.Modules.StockRequests;
using WarehouseManagement.Modules.Stocktakes;

namespace WarehouseManagement.Data;

public sealed partial class DemoSeeder
{
    [JsonPolymorphic(TypeDiscriminatorPropertyName = "action")]
    [JsonDerivedType(typeof(Request), "request")]
    [JsonDerivedType(typeof(Prepare), "prepare")]
    [JsonDerivedType(typeof(Handover), "handover")]
    [JsonDerivedType(typeof(Receive), "receive")]
    [JsonDerivedType(typeof(Reconcile), "reconcile")]
    [JsonDerivedType(typeof(Count), "count")]
    [JsonDerivedType(typeof(Submit), "submit")]
    [JsonDerivedType(typeof(Approve), "approve")]
    [JsonDerivedType(typeof(Reject), "reject")]
    [JsonDerivedType(typeof(RequestInfo), "requestInfo")]
    abstract record SeedEvent
    {
        public required TimeSpan At { get; init; }
        public required string Actor { get; init; }
        public required string Ref { get; init; }
    }

    sealed record Request(string Requester, string Department, string Receiver, string Purpose,
        int NeededInDays, Dictionary<string, int> Quantities) : SeedEvent;
    sealed record Prepare(string Request) : SeedEvent;
    sealed record Handover(TimeSpan LeftAt, string ConditionNote, string? Notes = null) : SeedEvent;
    sealed record Receive(string Supplier, string DeliveredBy, string DeliveryNote, ReceiptLine[] Lines,
        string? DiscrepancyReason = null, string? IsolationArea = null, string? Notes = null) : SeedEvent;
    sealed record ReceiptLine(string Sku, int Document, int Accepted, int Damaged);
    sealed record Reconcile(TimeSpan OccurredAt, string ContactName, string Outcome, string ActionTaken) : SeedEvent;
    sealed record Count(string Area, string Participants, List<string?> Skus) : SeedEvent;
    sealed record Submit(string ProposedAction, CountLine[] Lines) : SeedEvent;
    sealed record CountLine(string Sku, int CountedQuantity, int ProposedQuantity, string? Reason = null,
        bool? AllLocationsCounted = null);
    sealed record Approve : SeedEvent;
    abstract record Review(string Reason) : SeedEvent;
    sealed record Reject(string Reason) : Review(Reason);
    sealed record RequestInfo(string Reason) : Review(Reason);

    // ref chỉ liên kết các bước trong tệp. ID, số dư và nhật ký được tạo khi ghi vào kho.
    async Task ReplayAsync(SeedEvent[] events, DateTimeOffset opening, DateTimeOffset now,
        Dictionary<string, User> users, Dictionary<string, Supplier> suppliers)
    {
        var documents = new Dictionary<string, IDocument>();
        var previous = opening;
        foreach (var step in events)
        {
            var at = opening + step.At;
            if (at < previous || at > now)
                throw new InvalidDataException($"Sai thứ tự hoặc thời điểm của {step.Ref}.");
            previous = at;
            if (users.GetValueOrDefault(step.Actor) is not { IsActive: true } actor)
                throw new InvalidDataException($"Không có tài khoản hoạt động {step.Actor}.");

            var doc = documents.GetValueOrDefault(step.Ref);
            if (doc != null) db.Attach(doc);
            switch (step)
            {
                case Request row when doc == null:
                    var request = await BuildRequestAsync(row, users[row.Requester], actor, at);
                    await CreateAsync(request, "STOCK_REQUEST", request.Status, StockRequestService.Snapshot(request));
                    break;
                case Prepare row when doc == null && actor is WarehouseClerk
                    && documents.GetValueOrDefault(row.Request) is StockRequest { Status: StockRequestStatus.Approved } approved:
                    db.Attach(approved);
                    var issue = new StockIssue
                    {
                        Request = approved, RequestId = approved.Id, CreatedById = actor.Id, CreatedAt = at,
                        ClientRequestId = Guid.NewGuid(),
                        Lines = approved.Lines.Select(l => new StockIssueLine
                        {
                            Sku = l.Sku, ItemName = l.ItemName, Unit = l.Unit, ApprovedQuantity = l.Quantity,
                        }).ToList(),
                    };
                    await CreateAsync(issue, "STOCK_ISSUE", issue.Status);
                    break;
                case Handover row when actor is WarehouseClerk && doc is StockIssue { Status: StockIssueStatus.Ready } ready:
                    await HandOverAsync(ready, row, actor.Id, opening + row.LeftAt, at);
                    break;
                case Receive row when doc == null && actor is WarehouseClerk:
                    var receipt = await receipts.ReadDraftAsync(new CreateStockReceiptRequest(
                        suppliers[row.Supplier].Id, row.DeliveredBy, StockRequestService.DateVietnam(at), row.DeliveryNote,
                        row.DiscrepancyReason, row.IsolationArea, row.Notes,
                        [.. row.Lines.Select(l => new CreateStockReceiptLineDto(l.Sku, l.Document,
                            checked(l.Accepted + l.Damaged), l.Accepted, l.Damaged))], null), default);
                    receipt.CreatedById = actor.Id;
                    receipt.CreatedAt = at;
                    receipt.ClientRequestId = Guid.NewGuid();
                    await CreateAsync(receipt, "STOCK_RECEIPT", receipt.Status, StockReceiptService.Snapshot(receipt));
                    break;
                case Reconcile row when actor is WarehouseClerk
                    && doc is StockReceipt { Status: StockReceiptStatus.Pending or StockReceiptStatus.NeedsInfo } delivery
                    && opening + row.OccurredAt >= delivery.CreatedAt && row.OccurredAt <= row.At:
                    delivery.Reconciliations.Add(new StockReceiptReconciliation
                    {
                        ContactName = row.ContactName, OccurredAt = opening + row.OccurredAt, Outcome = row.Outcome,
                        ActionTaken = row.ActionTaken, RecordedById = actor.Id, RecordedAt = at,
                    });
                    delivery.Version++;
                    break;
                case Count row when doc == null && actor is WarehouseClerk:
                    var count = await OpenCountAsync(row, actor.Id, at);
                    await CreateAsync(count, "STOCKTAKE", count.Status, StocktakeService.Snapshot(count));
                    break;
                case Submit row when actor is WarehouseClerk
                    && doc is Stocktake { Status: StocktakeStatus.Counting } open && open.CreatedById == actor.Id:
                    await SubmitAsync(open, row, actor.Id, at);
                    break;
                case Approve when actor is WarehouseManager && doc != null && actor.Id != doc.CreatedById:
                    await ApproveAsync(doc, actor.Id, at);
                    break;
                case Review row when actor is WarehouseManager && doc != null && actor.Id != doc.CreatedById:
                    ReviewDocument(doc, row, actor.Id, at);
                    break;
                default:
                    throw new InvalidDataException($"Bước {step.GetType().Name} không hợp lệ cho {step.Ref} của {step.Actor}.");
            }

            await db.SaveChangesAsync();
            db.ChangeTracker.Clear();

            async Task CreateAsync(IDocument document, string type, string status, object? after = null)
            {
                documents.Add(step.Ref, document);
                db.Add(document);
                await db.SaveChangesAsync();
                Audit(type, document.Id, "CREATE", actor.Id, null, status, at, after: after);
            }
        }
    }

    async Task<StockRequest> BuildRequestAsync(Request row, User requester, User actor, DateTimeOffset at)
    {
        if (!requester.IsActive || requester.GetRole() != UserRole.REQUESTER || (actor != requester && actor is not WarehouseClerk))
            throw new InvalidDataException($"Không được lập đề nghị cho {row.Requester}.");
        var (department, receiver, purpose) = StockRequestService.ValidateHeader(row.Department, row.Receiver, row.Purpose);
        var neededOn = StockRequestService.DateVietnam(at).AddDays(row.NeededInDays);
        StockRequestService.ValidateNeededOn(neededOn, at);
        return new StockRequest
        {
            RequesterId = requester.Id, CreatedById = actor.Id, Department = department,
            Receiver = receiver, Purpose = purpose, CreatedAt = at, NeededOn = neededOn, ClientRequestId = Guid.NewGuid(),
            Lines = await requests.LockAndBuildLinesAsync(
                [.. row.Quantities.Select(q => new CreateStockRequestLineDto(q.Key, q.Value))], default),
        };
    }

    async Task<Stocktake> OpenCountAsync(Count row, long actorId, DateTimeOffset at)
    {
        var (area, participants) = StocktakeService.ValidateOpenHeader(row.Area, row.Participants);
        var skus = StocktakeService.ValidateRequestedSkus(row.Skus);
        var items = await stock.LockItemsAsync(skus, default);
        return new Stocktake
        {
            Area = area, Participants = participants, CreatedById = actorId,
            CreatedAt = at, CountedAt = at, ClientRequestId = Guid.NewGuid(),
            Lines = skus.Select(sku => new StocktakeLine
            {
                Sku = sku, ItemName = items[sku].Name, Unit = items[sku].Unit,
                BookQuantity = items[sku].OnHand, StockVersion = items[sku].StockVersion,
            }).ToList(),
        };
    }

    async Task SubmitAsync(Stocktake count, Submit row, long actorId, DateTimeOffset at)
    {
        var before = StocktakeService.Snapshot(count);
        var action = StocktakeService.ValidateOptionalAction(row.ProposedAction);
        var submitted = StocktakeService.ValidateSubmittedLines(
            [.. row.Lines.Select(l => new SubmitStocktakeLineDto(l.Sku, l.CountedQuantity,
                l.ProposedQuantity, l.Reason, l.AllLocationsCounted))], count.Lines.ToDictionary(l => l.Sku));
        var items = await stock.LockItemsAsync(submitted.Keys, default);
        StocktakeService.EnsureSnapshotFresh(count.Lines, items, "Tồn kho đã thay đổi sau khi mở kiểm kê.");
        var result = StocktakeService.EvaluateCountedLines(count.Lines, submitted, items);
        foreach (var line in count.Lines)
        {
            var next = result.LinesBySku[line.Sku];
            line.CountedQuantity = next.Counted;
            line.ProposedQuantity = next.Proposed;
            line.AllLocationsCounted = next.AllLocationsCounted;
            line.Reason = next.Reason;
        }
        if (result.AllMatched) count.SubmitClosed(action);
        else count.SubmitPending(action);
        Audit("STOCKTAKE", count.Id, "SUBMIT", actorId, StocktakeStatus.Counting,
            count.Status, at, action, before, StocktakeService.Snapshot(count));
    }

    async Task ApproveAsync(IDocument doc, long actorId, DateTimeOffset at)
    {
        switch (doc)
        {
            case StockRequest { Status: StockRequestStatus.Pending } request:
                var reservation = Audit("STOCK_REQUEST", request.Id, "APPROVE", actorId, request.Status,
                    StockRequestStatus.Approved, at);
                await stock.ReserveAsync(reservation, request.Lines.ToDictionary(l => l.Sku, l => l.Quantity), default);
                request.Approve(actorId, at);
                break;
            case StockIssue { Status: StockIssueStatus.Pending, Request.Status: StockRequestStatus.Approved } issue:
                issue.Approve(actorId, at);
                Audit("STOCK_ISSUE", issue.Id, "APPROVE", actorId, StockIssueStatus.Pending, issue.Status, at);
                break;
            case StockReceipt { Status: StockReceiptStatus.Pending } receipt:
                var items = await stock.LockItemsAsync(receipt.Lines.Select(l => l.Sku), default);
                receipt.Approve(actorId, at);
                var incoming = Audit("STOCK_RECEIPT", receipt.Id, "APPROVE", actorId,
                    StockReceiptStatus.Pending, receipt.Status, at,
                    before: items.ToDictionary(p => p.Key, p => p.Value.OnHand),
                    after: receipt.Lines.ToDictionary(l => l.Sku, l => items[l.Sku].OnHand + l.AcceptedQuantity));
                await stock.MoveAsync(incoming, StockMovementKind.Receipt,
                    receipt.Lines.Select(l => new StockChange(l.Sku, l.AcceptedQuantity, 0, l.DamagedQuantity)), default);
                break;
            case Stocktake { Status: StocktakeStatus.Pending } count:
                var current = await stock.LockItemsAsync(count.Lines.Select(l => l.Sku), default);
                StocktakeService.EnsureSnapshotFresh(count.Lines, current, "Tồn kho đã thay đổi sau kiểm kê.");
                StocktakeService.EnsureNotBelowReserved(count.Lines, current);
                var changed = count.Lines.Where(l => l.ProposedQuantity != l.BookQuantity).ToArray();
                count.Approve(actorId, at);
                var adjustment = Audit("STOCKTAKE", count.Id, "APPROVE", actorId, StocktakeStatus.Pending,
                    count.Status, at, before: changed.ToDictionary(l => l.Sku, l => l.BookQuantity),
                    after: changed.ToDictionary(l => l.Sku, l => l.ProposedQuantity));
                await stock.MoveAsync(adjustment, StockMovementKind.Adjustment,
                    changed.Select(l => new StockChange(l.Sku, l.ProposedQuantity!.Value - l.BookQuantity, 0)), default);
                break;
            default:
                throw new InvalidDataException($"Không thể duyệt {doc.GetType().Name} số {doc.Id}.");
        }
    }

    void ReviewDocument(IDocument doc, Review row, long actorId, DateTimeOffset at)
    {
        var action = row is Reject ? "REJECT" : "REQUEST_INFO";
        var reason = StockRequestService.ValidateReviewReason(row.Reason, "Lý do");
        switch (doc)
        {
            case StockRequest { Status: StockRequestStatus.Pending } request:
                if (row is Reject) request.Reject(actorId, reason, at);
                else request.RequestInfo(actorId, reason, at);
                Audit("STOCK_REQUEST", request.Id, action, actorId, StockRequestStatus.Pending, request.Status, at, reason);
                break;
            case StockReceipt { Status: StockReceiptStatus.Pending } receipt:
                if (row is Reject) receipt.Reject(actorId, reason, at);
                else receipt.RequestInfo(actorId, reason, at);
                Audit("STOCK_RECEIPT", receipt.Id, action, actorId, StockReceiptStatus.Pending, receipt.Status, at, reason);
                break;
            default:
                throw new InvalidDataException($"Không thể xử lý {row.Ref}.");
        }
    }

    async Task HandOverAsync(StockIssue issue, Handover row, long actorId, DateTimeOffset leftAt, DateTimeOffset at)
    {
        if (issue.Request.Status != StockRequestStatus.Approved || issue.ApprovedAt == null
            || leftAt < issue.ApprovedAt || leftAt > at || row.ConditionNote.Trim().Length is 0 or > 200 || row.Notes?.Length > 500)
            throw new InvalidDataException($"Thông tin bàn giao {row.Ref} không hợp lệ.");

        var quantities = issue.Lines.ToDictionary(l => l.Sku, l => l.ApprovedQuantity);
        var items = await stock.LockItemsAsync(quantities.Keys, default);
        var handover = Audit("STOCK_ISSUE", issue.Id, "COMPLETE", actorId, issue.Status, StockIssueStatus.Completed, at,
            before: items.ToDictionary(p => p.Key, p => p.Value.OnHand),
            after: items.ToDictionary(p => p.Key, p => p.Value.OnHand - quantities[p.Key]));
        await stock.IssueReservedAsync(handover, quantities, default);
        foreach (var line in issue.Lines) line.IssuedQuantity = line.ApprovedQuantity;
        issue.Complete(actorId, row.ConditionNote, row.Notes, leftAt, at);
        issue.Request.Complete();
        Audit("STOCK_REQUEST", issue.RequestId, "COMPLETE", actorId, StockRequestStatus.Approved, issue.Request.Status, at);
    }

    AuditEvent Audit(string type, long id, string action, long actorId, string? from, string to,
        DateTimeOffset at, string? reason = null, object? before = null, object? after = null)
    {
        var entry = AuditEvent.For(type, id, action, actorId, from, to, reason, before, after);
        entry.OccurredAt = at;
        db.Add(entry);
        return entry;
    }
}
