import { prisma } from '../config/prisma';
import { logger } from '../utils/logger';

export interface ActivityEventInput {
  userId?: string;
  action: string;
  resourceType?: string;
  resourceId?: string;
  severity?: 'info' | 'warn' | 'security';
  ipAddress?: string;
  metadata?: Record<string, unknown>;
}

export async function logActivity(input: ActivityEventInput): Promise<void> {
  try {
    await prisma.activityLog.create({
      data: {
        userId: input.userId || null,
        action: input.action,
        resourceType: input.resourceType || null,
        resourceId: input.resourceId || null,
        severity: input.severity || 'info',
        ipAddress: input.ipAddress || null,
        metadataJson: input.metadata ? JSON.stringify(input.metadata) : null,
      },
    });
  } catch (err) {
    logger.warn('Failed to write activity log', { action: input.action, err: (err as Error).message });
  }
}
