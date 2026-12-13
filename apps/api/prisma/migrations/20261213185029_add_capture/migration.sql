-- AlterTable
ALTER TABLE "Detection" ADD COLUMN     "captureId" UUID;

-- CreateTable
CREATE TABLE "Capture" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "deploymentId" UUID NOT NULL,
    "capturedAt" TIMESTAMPTZ(3) NOT NULL,
    "imageKey" TEXT NOT NULL,
    "publishedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Capture_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Capture_eventId_key" ON "Capture"("eventId");

-- CreateIndex
CREATE INDEX "Capture_deploymentId_capturedAt_idx" ON "Capture"("deploymentId", "capturedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Detection_captureId_key" ON "Detection"("captureId");

-- AddForeignKey
ALTER TABLE "Capture" ADD CONSTRAINT "Capture_deploymentId_fkey" FOREIGN KEY ("deploymentId") REFERENCES "Deployment"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Detection" ADD CONSTRAINT "Detection_captureId_fkey" FOREIGN KEY ("captureId") REFERENCES "Capture"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
