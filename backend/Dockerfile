# syntax=docker/dockerfile:1

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

COPY WarehouseManagement.csproj dotnet-tools.json ./
COPY .config/ .config/
RUN dotnet restore WarehouseManagement.csproj
RUN dotnet tool restore

COPY . .
RUN dotnet publish WarehouseManagement.csproj -c Release --no-restore -o /app/publish
RUN dotnet ef migrations bundle --configuration Release -o /app/efbundle --force

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
# Npgsql probes the system GSSAPI library while opening PostgreSQL connections.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgssapi-krb5-2 \
    && rm -rf /var/lib/apt/lists/*

ENV ASPNETCORE_HTTP_PORTS=8080 \
    DOTNET_CLI_TELEMETRY_OPTOUT=1

COPY --from=build /app/publish ./
COPY --from=build /app/efbundle ./efbundle

USER $APP_UID
EXPOSE 8080
ENTRYPOINT ["dotnet", "WarehouseManagement.dll"]
