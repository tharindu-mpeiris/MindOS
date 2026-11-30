-- CreateEnum
CREATE TYPE "McpTransport" AS ENUM ('STDIO', 'SSE', 'HTTP');

-- CreateEnum
CREATE TYPE "McpConnectionStatus" AS ENUM ('UNKNOWN', 'CONNECTING', 'CONNECTED', 'ERROR', 'DISABLED');

-- DropIndex
DROP INDEX "embeddings_content_trgm_idx";

-- DropIndex
DROP INDEX "embeddings_embedding_hnsw_idx";

-- CreateTable
CREATE TABLE "mcp_servers" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "transport" "McpTransport" NOT NULL DEFAULT 'STDIO',
    "command" TEXT,
    "args" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "url" TEXT,
    "headers" JSONB NOT NULL DEFAULT '{}',
    "env" JSONB NOT NULL DEFAULT '{}',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "status" "McpConnectionStatus" NOT NULL DEFAULT 'UNKNOWN',
    "lastError" TEXT,
    "lastCheckedAt" TIMESTAMP(3),
    "toolCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mcp_servers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mcp_servers_userId_enabled_idx" ON "mcp_servers"("userId", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "mcp_servers_userId_name_key" ON "mcp_servers"("userId", "name");

-- AddForeignKey
ALTER TABLE "mcp_servers" ADD CONSTRAINT "mcp_servers_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
