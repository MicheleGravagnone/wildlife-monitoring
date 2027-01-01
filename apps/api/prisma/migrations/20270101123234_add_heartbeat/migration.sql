-- CreateEnum
CREATE TYPE "PowerSource" AS ENUM ('battery', 'solar');

-- CreateTable
CREATE TABLE "Heartbeat" (
    "id" UUID NOT NULL,
    "sensorId" UUID NOT NULL,
    "sentAt" TIMESTAMPTZ(3) NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "batteryPercent" DOUBLE PRECISION NOT NULL,
    "batteryVoltage" DOUBLE PRECISION NOT NULL,
    "rssi" INTEGER,
    "firmwareVersion" TEXT NOT NULL,
    "temperatureC" DOUBLE PRECISION,
    "storageUsedPercent" DOUBLE PRECISION,
    "uptimeSeconds" INTEGER NOT NULL,
    "powerSource" "PowerSource" NOT NULL,
    "uploadRetries24h" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Heartbeat_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Heartbeat_sensorId_receivedAt_idx" ON "Heartbeat"("sensorId", "receivedAt");

-- AddForeignKey
ALTER TABLE "Heartbeat" ADD CONSTRAINT "Heartbeat_sensorId_fkey" FOREIGN KEY ("sensorId") REFERENCES "Sensor"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
