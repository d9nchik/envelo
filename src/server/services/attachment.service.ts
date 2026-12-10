import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { transactionAttachments, transactions } from "@/db/schema";
import { HttpError } from "@/lib/http";
import type { TransactionAttachmentDTO } from "@/lib/types";

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_MIME_EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "application/pdf": ".pdf",
};

function getUploadRoot(): string {
  const dir = process.env.UPLOAD_DIR || path.join(/*turbopackIgnore: true*/ process.cwd(), "uploads");
  return path.resolve(/*turbopackIgnore: true*/ dir);
}

function toAttachmentDTO(
  planId: string,
  row: typeof transactionAttachments.$inferSelect,
): TransactionAttachmentDTO {
  return {
    id: row.id,
    transactionId: row.transactionId,
    fileName: row.fileName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    url: `/api/plans/${planId}/attachments/${row.id}`,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listTransactionAttachments(
  planId: string,
  transactionId: string,
): Promise<TransactionAttachmentDTO[]> {
  const rows = await db
    .select()
    .from(transactionAttachments)
    .where(
      and(
        eq(transactionAttachments.planId, planId),
        eq(transactionAttachments.transactionId, transactionId),
      ),
    )
    .orderBy(asc(transactionAttachments.createdAt));

  return rows.map((r) => toAttachmentDTO(planId, r));
}

export async function saveTransactionAttachment(
  planId: string,
  transactionId: string,
  input: {
    fileName: string;
    mimeType: string;
    bytes: Uint8Array;
  },
): Promise<TransactionAttachmentDTO> {
  const [txRow] = await db
    .select({ id: transactions.id })
    .from(transactions)
    .where(and(eq(transactions.id, transactionId), eq(transactions.planId, planId)))
    .limit(1);
  if (!txRow) throw new HttpError(404, "Transaction not found");

  const ext = ALLOWED_MIME_EXT[input.mimeType];
  if (!ext) {
    throw new HttpError(
      400,
      "Unsupported file type. Allowed: JPEG, PNG, WebP, GIF, or PDF.",
    );
  }
  if (input.bytes.byteLength === 0) {
    throw new HttpError(400, "File is empty");
  }
  if (input.bytes.byteLength > MAX_ATTACHMENT_BYTES) {
    throw new HttpError(413, "File exceeds 10 MB limit");
  }

  const safeName =
    input.fileName
      .replace(/[^\w.\- ()]/g, "_")
      .trim()
      .slice(0, 120) || `receipt${ext}`;
  const storedFileName = `${crypto.randomUUID()}${ext}`;
  const relPath = `${planId}/${storedFileName}`;
  const absDir = path.join(/*turbopackIgnore: true*/ getUploadRoot(), planId);
  const absPath = path.join(/*turbopackIgnore: true*/ getUploadRoot(), relPath);

  await fs.mkdir(/*turbopackIgnore: true*/ absDir, { recursive: true });
  await fs.writeFile(/*turbopackIgnore: true*/ absPath, input.bytes);

  try {
    const [created] = await db
      .insert(transactionAttachments)
      .values({
        planId,
        transactionId,
        fileName: safeName,
        mimeType: input.mimeType,
        sizeBytes: input.bytes.byteLength,
        storagePath: relPath,
      })
      .returning();

    if (!created) throw new HttpError(500, "Failed to save attachment");
    return toAttachmentDTO(planId, created);
  } catch (err) {
    await fs.unlink(absPath).catch(() => {});
    throw err;
  }
}

export async function getAttachmentFile(
  planId: string,
  attachmentId: string,
): Promise<{
  fileName: string;
  mimeType: string;
  bytes: Buffer;
}> {
  const [row] = await db
    .select()
    .from(transactionAttachments)
    .where(
      and(
        eq(transactionAttachments.id, attachmentId),
        eq(transactionAttachments.planId, planId),
      ),
    )
    .limit(1);
  if (!row) throw new HttpError(404, "Attachment not found");

  const root = getUploadRoot();
  const absPath = path.resolve(/*turbopackIgnore: true*/ root, row.storagePath);
  if (!absPath.startsWith(root + path.sep)) {
    throw new HttpError(400, "Invalid storage path");
  }

  try {
    const bytes = await fs.readFile(/*turbopackIgnore: true*/ absPath);
    return {
      fileName: row.fileName,
      mimeType: row.mimeType,
      bytes,
    };
  } catch {
    throw new HttpError(404, "Attachment file missing from storage");
  }
}

export async function deleteTransactionAttachment(
  planId: string,
  attachmentId: string,
): Promise<void> {
  const [deleted] = await db
    .delete(transactionAttachments)
    .where(
      and(
        eq(transactionAttachments.id, attachmentId),
        eq(transactionAttachments.planId, planId),
      ),
    )
    .returning();

  if (!deleted) throw new HttpError(404, "Attachment not found");

  const root = getUploadRoot();
  const absPath = path.resolve(/*turbopackIgnore: true*/ root, deleted.storagePath);
  if (absPath.startsWith(root + path.sep)) {
    await fs.unlink(/*turbopackIgnore: true*/ absPath).catch(() => {});
  }
}
