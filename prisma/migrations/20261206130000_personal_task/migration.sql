-- CreateTable
CREATE TABLE "personal_task" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "dueDate" TEXT NOT NULL,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "doneAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "personal_task_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "personal_task_userId_done_dueDate_idx" ON "personal_task"("userId", "done", "dueDate");

-- AddForeignKey
ALTER TABLE "personal_task" ADD CONSTRAINT "personal_task_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
