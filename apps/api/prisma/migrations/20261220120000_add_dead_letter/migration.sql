-- CreateTable
CREATE TABLE "DeadLetter" (
    "id" UUID NOT NULL,
    "queue" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "deadLetteredAt" TIMESTAMPTZ(3) NOT NULL,
    "eventId" UUID,
    "deploymentId" TEXT,
    "reason" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL,
    "payload" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeadLetter_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DeadLetter_fingerprint_key" ON "DeadLetter"("fingerprint");

-- CreateIndex
CREATE INDEX "DeadLetter_deadLetteredAt_id_idx" ON "DeadLetter"("deadLetteredAt", "id");

