CREATE TABLE "LogisticsLiveLocation" (
  "jobId" UUID NOT NULL,
  "courierId" UUID NOT NULL,
  "sessionId" UUID NOT NULL,
  "latitude" DOUBLE PRECISION NOT NULL,
  "longitude" DOUBLE PRECISION NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LogisticsLiveLocation_pkey" PRIMARY KEY ("jobId"),
  CONSTRAINT "LogisticsLiveLocation_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "LogisticsJob" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "LogisticsLiveLocation_expiresAt_idx" ON "LogisticsLiveLocation" ("expiresAt");
