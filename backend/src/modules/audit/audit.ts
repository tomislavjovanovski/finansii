import type { Prisma, PrismaClient } from '../../db';
import { hashIp } from '../../shared/crypto';

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId?: string | undefined;
  householdId?: string | null | undefined;
  actorUserId?: string | null | undefined;
  /** IDs and counts only. Never amounts, descriptions, names or tokens. */
  metadata?: Prisma.InputJsonObject | undefined;
  ip?: string | undefined;
}

type AuditWriter = Pick<PrismaClient, 'auditLog'>;

export async function writeAudit(
  db: AuditWriter,
  sessionSecret: string,
  entry: AuditEntry,
): Promise<void> {
  await db.auditLog.create({
    data: {
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      householdId: entry.householdId ?? null,
      actorUserId: entry.actorUserId ?? null,
      ...(entry.metadata ? { metadata: entry.metadata } : {}),
      ipHash: hashIp(sessionSecret, entry.ip),
    },
  });
}
