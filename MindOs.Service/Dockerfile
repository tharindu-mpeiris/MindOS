# syntax=docker/dockerfile:1
# Build from the repository root:
#   docker build -f MindOs.Service/Dockerfile --target runtime  .   # the API
#   docker build -f MindOs.Service/Dockerfile --target migrator .   # one-shot migrations

# ── Build ───────────────────────────────────────────────────────────────────
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

# Restore first, from the project files alone, so the package layer is cached
# and only re-downloads when a dependency changes — not on every code edit.
COPY MindOs.Service/Directory.Build.props MindOs.Service/Directory.Packages.props MindOs.Service/global.json MindOs.Service/.editorconfig ./
COPY MindOs.Service/src/MindOs.Service.Domain/MindOs.Service.Domain.csproj                 src/MindOs.Service.Domain/
COPY MindOs.Service/src/MindOs.Service.Application/MindOs.Service.Application.csproj       src/MindOs.Service.Application/
COPY MindOs.Service/src/MindOs.Service.Infrastructure/MindOs.Service.Infrastructure.csproj src/MindOs.Service.Infrastructure/
COPY MindOs.Service/src/MindOs.Service.Api/MindOs.Service.Api.csproj                       src/MindOs.Service.Api/
RUN dotnet restore src/MindOs.Service.Api/MindOs.Service.Api.csproj

COPY MindOs.Service/src ./src
# Same analyser policy as CI: warnings are errors here too.
RUN dotnet publish src/MindOs.Service.Api/MindOs.Service.Api.csproj \
      --configuration Release --no-restore --output /app/publish /p:UseAppHost=false

# ── Migration bundle ────────────────────────────────────────────────────────
# A self-contained executable of every migration. Applied by a one-shot
# container before the API starts, so the API never migrates on boot — two
# replicas racing to migrate the same database is how schemas get corrupted.
FROM build AS bundle
RUN dotnet tool install --global dotnet-ef --version 10.0.13
ENV PATH="${PATH}:/root/.dotnet/tools"
RUN dotnet ef migrations bundle \
      --project src/MindOs.Service.Infrastructure \
      --startup-project src/MindOs.Service.Infrastructure \
      --self-contained --target-runtime linux-x64 \
      --output /app/efbundle

FROM mcr.microsoft.com/dotnet/runtime-deps:10.0 AS migrator
# Npgsql probes for Kerberos (GSSAPI) support on connect; runtime-deps omits the
# library the aspnet image ships, which logs a spurious error on every run.
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgssapi-krb5-2 \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=bundle /app/efbundle ./efbundle
USER $APP_UID
# The connection string is passed at run time; it creates the database if absent.
ENTRYPOINT ["./efbundle"]

# ── Runtime ─────────────────────────────────────────────────────────────────
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=build /app/publish ./

# The image's built-in non-root user; nothing here needs root.
USER $APP_UID
ENV ASPNETCORE_URLS=http://+:8080 \
    DOTNET_RUNNING_IN_CONTAINER=true
EXPOSE 8080

# Probes /health without curl, which the slim image does not ship: bash's
# /dev/tcp sends a raw HTTP request and the check passes only on a 200.
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=5 \
  CMD ["bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/8080 && printf 'GET /health HTTP/1.0\\r\\nHost: localhost\\r\\n\\r\\n' >&3 && head -n1 <&3 | grep -q ' 200 '"]

ENTRYPOINT ["dotnet", "MindOs.Service.Api.dll"]
