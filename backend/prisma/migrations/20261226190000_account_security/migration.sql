-- AlterTable
ALTER TABLE "RefreshSession" ADD COLUMN     "authenticatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "credentialId" TEXT,
ADD COLUMN     "family" TEXT,
ADD COLUMN     "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "method" TEXT NOT NULL DEFAULT 'LEGACY',
ADD COLUMN     "verifiedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "AccountSecurity" (
    "userId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "encrypted" TEXT,
    "lastStep" BIGINT,
    "recovery" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "version" INTEGER NOT NULL DEFAULT 0,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "blockedUntil" TIMESTAMP(3),
    "credentialsAt" TIMESTAMP(3),
    "emailAlerts" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "AccountSecurity_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "AccountKey" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "publicKey" BYTEA NOT NULL,
    "counter" BIGINT NOT NULL,
    "transports" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "AccountKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountChallenge" (
    "digest" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "userId" TEXT,
    "tenantId" TEXT,
    "sessionId" TEXT,
    "payload" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountChallenge_pkey" PRIMARY KEY ("digest")
);

-- CreateTable
CREATE TABLE "AccountEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "method" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "AccountEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountPolicy" (
    "tenantId" TEXT NOT NULL,
    "requiredRoles" "RoleKey"[] DEFAULT ARRAY[]::"RoleKey"[],
    "strongAdmin" BOOLEAN NOT NULL DEFAULT false,
    "allowKeys" BOOLEAN NOT NULL DEFAULT true,
    "maxMinutes" INTEGER NOT NULL DEFAULT 0,
    "idleMinutes" INTEGER NOT NULL DEFAULT 0,
    "revision" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "AccountPolicy_pkey" PRIMARY KEY ("tenantId")
);

-- CreateIndex
CREATE INDEX "AccountSecurity_tenantId_idx" ON "AccountSecurity"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "AccountSecurity_userId_tenantId_key" ON "AccountSecurity"("userId", "tenantId");

-- CreateIndex
CREATE INDEX "AccountKey_tenantId_userId_idx" ON "AccountKey"("tenantId", "userId");

-- CreateIndex
CREATE INDEX "AccountChallenge_expiresAt_idx" ON "AccountChallenge"("expiresAt");

-- CreateIndex
CREATE INDEX "AccountChallenge_userId_purpose_idx" ON "AccountChallenge"("userId", "purpose");

-- CreateIndex
CREATE INDEX "AccountEvent_tenantId_userId_createdAt_idx" ON "AccountEvent"("tenantId", "userId", "createdAt");

-- CreateIndex
CREATE INDEX "AccountEvent_createdAt_idx" ON "AccountEvent"("createdAt");

-- AddForeignKey
ALTER TABLE "AccountSecurity" ADD CONSTRAINT "AccountSecurity_userId_tenantId_fkey" FOREIGN KEY ("userId", "tenantId") REFERENCES "User"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountKey" ADD CONSTRAINT "AccountKey_userId_tenantId_fkey" FOREIGN KEY ("userId", "tenantId") REFERENCES "User"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountEvent" ADD CONSTRAINT "AccountEvent_userId_tenantId_fkey" FOREIGN KEY ("userId", "tenantId") REFERENCES "User"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountPolicy" ADD CONSTRAINT "AccountPolicy_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
