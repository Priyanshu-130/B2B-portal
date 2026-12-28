import type { Database, DbClient } from '../../db/database.js';
import type { Role } from '../../security/rbac.js';

export interface AuditEventInput {
  tenantId?: string | null;
  actorUserId?: string | null;
  actorRole?: Role | 'ANONYMOUS' | 'SYSTEM';
  action: string;
  entityType: string;
  entityId?: string | null;
  outcome: 'SUCCESS' | 'DENIED' | 'FAILURE';
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

export class AuditService {
  constructor(private readonly db: Database) {}

  async log(event: AuditEventInput, tx?: DbClient): Promise<void> {
    const sql = `
      INSERT INTO audit_logs (
        tenant_id, actor_user_id, actor_role, action,
        entity_type, entity_id, outcome, metadata,
        ip_address, user_agent, request_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11)
    `;
    const params = [
      event.tenantId ?? null,
      event.actorUserId ?? null,
      event.actorRole ?? 'ANONYMOUS',
      event.action,
      event.entityType,
      event.entityId ?? null,
      event.outcome,
      JSON.stringify(event.metadata ?? {}),
      event.ipAddress ?? null,
      event.userAgent ?? null,
      event.requestId ?? null,
    ];

    if (tx) {
      await tx.query(sql, params);
    } else {
      await this.db.withSystemTransaction(async (sysTx) => {
        await sysTx.query(sql, params);
      });
    }
  }
}
