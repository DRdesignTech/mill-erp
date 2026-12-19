const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { parsePagination } = require('../../utils/pagination');
const { logActivity } = require('../activity.service');
const { getSettings } = require('../settings.service');
const logger = require('../../lib/logger');
const { renderTemplate } = require('./templateEngine');
const recipientService = require('./recipientService');
const inAppChannel = require('./notificationChannels/inApp');
const { DEFAULT_NOTIFICATION_RULES } = require('./notificationRulesSeed');

const NOTIFICATION_CATEGORIES = ['IMPORT', 'APPROVAL', 'PURCHASE', 'PICKUP', 'STOCK', 'PAYMENT', 'SALES', 'BANK', 'SYSTEM'];
const MAX_EVENT_ATTEMPTS = 3;

async function ensureDefaultRules(tx = null) {
  const client = tx || prisma;
  for (const rule of DEFAULT_NOTIFICATION_RULES) {
    if (!rule.eventType) continue;
    await client.notificationRule.upsert({
      where: { eventType: rule.eventType },
      update: {},
      create: {
        eventType: rule.eventType,
        enabled: true,
        category: rule.category,
        severity: rule.severity,
        titleTemplate: rule.titleTemplate,
        bodyTemplate: rule.bodyTemplate,
        recipientSpec: rule.recipientSpec,
        requiredPermission: rule.requiredPermission || null,
        groupWindowMinutes: rule.groupWindowMinutes || null,
        reminderHours: rule.reminderHours || null,
      },
    });
  }
}

function extractEntityNumber(payload = {}) {
  return (
    payload.entityNumber
    || payload.voucherNumber
    || payload.invoiceNumber
    || payload.receiptNumber
    || payload.paymentNumber
    || payload.expenseNumber
    || payload.documentNumber
    || payload.pickupNumber
    || payload.statementNumber
    || payload.batchNumber
    || payload.fileName
    || payload.label
    || null
  );
}

/**
 * Consumes unprocessed domain_events in batches using FOR UPDATE SKIP LOCKED.
 * Marks events processed inside the same transaction so crashes never lose or duplicate notifications.
 */
async function dispatchPendingEvents({ batchSize = 50 } = {}) {
  const processedEvents = [];
  let createdCount = 0;
  let groupedCount = 0;
  let failedCount = 0;

  const claimedIds = await prisma.$queryRaw`
    SELECT "id"
    FROM "domain_events"
    WHERE "processed_at" IS NULL
    ORDER BY "created_at" ASC
    LIMIT ${batchSize}
    FOR UPDATE SKIP LOCKED
  `;

  if (!claimedIds || claimedIds.length === 0) {
    return { claimed: 0, createdCount: 0, groupedCount: 0, failedCount: 0 };
  }

  for (const row of claimedIds) {
    const eventId = row.id;
    try {
      const outcome = await prisma.$transaction(async (tx) => {
        const event = await tx.domainEvent.findUnique({ where: { id: eventId } });
        if (!event || event.processedAt) return { skipped: true, created: 0, grouped: 0 };

        const rule = await tx.notificationRule.findUnique({ where: { eventType: event.type } });
        if (!rule || !rule.enabled) {
          await tx.domainEvent.update({
            where: { id: eventId },
            data: { processedAt: new Date(), lastError: null },
          });
          return { skipped: true, created: 0, grouped: 0 };
        }

        const recipientIds = await recipientService.resolve(event, rule, tx);
        let created = 0;
        let grouped = 0;

        if (recipientIds.length > 0) {
          // Load user preferences for this category in one query
          const prefs = await tx.notificationPreference.findMany({
            where: { userId: { in: recipientIds }, category: rule.category },
          });
          const prefMap = new Map(prefs.map((p) => [p.userId, p]));

          const title = renderTemplate(rule.titleTemplate, event.payload || {}, 200) || event.type;
          const body = renderTemplate(rule.bodyTemplate, event.payload || {}, 1000) || title;
          const entityNumber = extractEntityNumber(event.payload || {});
          const groupKey = rule.groupWindowMinutes ? `${rule.eventType}` : null;
          const windowCutoff = rule.groupWindowMinutes
            ? new Date(Date.now() - rule.groupWindowMinutes * 60 * 1000)
            : null;

          const toDeliver = [];

          for (const userId of recipientIds) {
            const pref = prefMap.get(userId);
            // CRITICAL always delivered regardless of preference opt-out
            if (rule.severity !== 'CRITICAL' && pref && pref.inApp === false) {
              continue;
            }

            if (groupKey && windowCutoff) {
              const existingGroup = await tx.notification.findFirst({
                where: {
                  userId,
                  groupKey,
                  dismissedAt: null,
                  updatedAt: { gte: windowCutoff },
                },
                orderBy: { updatedAt: 'desc' },
              });
              if (existingGroup) {
                const nextCount = existingGroup.count + 1;
                await tx.notification.update({
                  where: { id: existingGroup.id },
                  data: {
                    count: nextCount,
                    body: `${body} (${nextCount} events)`,
                    readAt: null,
                    severity: rule.severity,
                    title,
                  },
                });
                grouped += 1;
                continue;
              }
            }

            // Idempotent insert: unique (eventId, userId) prevents duplicates across crashes/retries
            const existingForEvent = await tx.notification.findFirst({
              where: { eventId: event.id, userId },
              select: { id: true },
            });
            if (existingForEvent) continue;

            const inserted = await tx.notification.create({
              data: {
                userId,
                eventId: event.id,
                category: rule.category,
                severity: rule.severity,
                title,
                body,
                entityType: event.entityType,
                entityId: event.entityId,
                entityNumber: entityNumber ? String(entityNumber).slice(0, 80) : null,
                groupKey,
                count: 1,
              },
            });
            toDeliver.push(inserted);
            created += 1;
          }

          if (toDeliver.length > 0) {
            await inAppChannel.deliver(tx, toDeliver);
          }
        }

        await tx.domainEvent.update({
          where: { id: eventId },
          data: { processedAt: new Date(), lastError: null },
        });
        return { skipped: false, created, grouped };
      });

      createdCount += outcome.created || 0;
      groupedCount += outcome.grouped || 0;
      processedEvents.push(eventId);
    } catch (err) {
      failedCount += 1;
      const errMsg = String(err?.message || 'Notification dispatch failed').slice(0, 500);
      logger.error('Failed to process domain event for notifications', { eventId, error: errMsg });

      const current = await prisma.domainEvent.findUnique({ where: { id: eventId }, select: { attempts: true } });
      const nextAttempts = (current?.attempts || 0) + 1;
      await prisma.domainEvent.update({
        where: { id: eventId },
        data: {
          attempts: nextAttempts,
          lastError: errMsg,
          // Poison-event guard: mark processed after max retries so queue never blocks
          ...(nextAttempts >= MAX_EVENT_ATTEMPTS ? { processedAt: new Date() } : {}),
        },
      });
    }
  }

  return {
    claimed: claimedIds.length,
    processed: processedEvents.length,
    createdCount,
    groupedCount,
    failedCount,
  };
}

async function listNotifications(userId, query = {}) {
  const { page, pageSize, skip, take } = parsePagination(query, ['createdAt'], '-createdAt');
  const where = { userId, dismissedAt: null };
  if (String(query.unread) === 'true') where.readAt = null;
  if (query.category) where.category = query.category;
  if (query.severity) where.severity = query.severity;
  if (query.from || query.to) {
    where.createdAt = {};
    if (query.from) where.createdAt.gte = new Date(`${query.from}T00:00:00.000Z`);
    if (query.to) where.createdAt.lte = new Date(`${query.to}T23:59:59.999Z`);
  }

  const [items, total] = await Promise.all([
    prisma.notification.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: 'desc' },
    }),
    prisma.notification.count({ where }),
  ]);

  return { items, meta: { page, pageSize, total } };
}

async function getUnreadCounts(userId) {
  const rows = await prisma.notification.groupBy({
    by: ['category'],
    where: { userId, readAt: null, dismissedAt: null },
    _count: { _all: true },
  });
  const byCategory = {};
  let total = 0;
  for (const r of rows) {
    byCategory[r.category] = r._count._all;
    total += r._count._all;
  }
  return { total, byCategory };
}

async function markAsRead(userId, id) {
  const existing = await prisma.notification.findFirst({ where: { id, userId } });
  if (!existing) throw new AppError('NOT_FOUND', 'Notification not found');
  if (existing.readAt) return existing;
  return prisma.notification.update({
    where: { id },
    data: { readAt: new Date() },
  });
}

async function markAllRead(userId, category = null) {
  const where = { userId, readAt: null, dismissedAt: null };
  if (category) where.category = category;
  const result = await prisma.notification.updateMany({
    where,
    data: { readAt: new Date() },
  });
  return { updatedCount: result.count };
}

async function dismissNotification(userId, id) {
  const existing = await prisma.notification.findFirst({ where: { id, userId } });
  if (!existing) throw new AppError('NOT_FOUND', 'Notification not found');
  return prisma.notification.update({
    where: { id },
    data: { dismissedAt: new Date(), readAt: existing.readAt || new Date() },
  });
}

async function getPreferences(userId) {
  const rows = await prisma.notificationPreference.findMany({ where: { userId } });
  const map = new Map(rows.map((r) => [r.category, r]));
  return NOTIFICATION_CATEGORIES.map((category) => {
    const existing = map.get(category);
    return {
      category,
      inApp: existing ? existing.inApp : true,
      email: existing ? existing.email : false,
      version: existing ? existing.version : 0,
    };
  });
}

async function updatePreferences(userId, preferences, { ip = null, requestId = null } = {}) {
  const updated = await prisma.$transaction(async (tx) => {
    const out = [];
    for (const item of preferences) {
      const existing = await tx.notificationPreference.findUnique({
        where: { userId_category: { userId, category: item.category } },
      });
      if (existing) {
        const next = await tx.notificationPreference.update({
          where: { id: existing.id },
          data: {
            inApp: item.inApp !== undefined ? item.inApp : existing.inApp,
            email: item.email !== undefined ? item.email : existing.email,
            version: { increment: 1 },
          },
        });
        out.push(next);
      } else {
        const next = await tx.notificationPreference.create({
          data: {
            userId,
            category: item.category,
            inApp: item.inApp !== undefined ? item.inApp : true,
            email: item.email !== undefined ? item.email : false,
          },
        });
        out.push(next);
      }
    }
    await logActivity(tx, {
      userId,
      action: 'NOTIFICATION_PREFERENCES_UPDATED',
      entityType: 'notification_preference',
      entityId: userId,
      after: { count: out.length },
      ip,
      requestId,
    });
    return out;
  });
  return updated;
}

async function listRules() {
  return prisma.notificationRule.findMany({ orderBy: [{ category: 'asc' }, { eventType: 'asc' }] });
}

async function updateRule(id, data, { actorUserId, ip = null, requestId = null } = {}) {
  const existing = await prisma.notificationRule.findUnique({ where: { id } });
  if (!existing) throw new AppError('NOT_FOUND', 'Notification rule not found');
  if (data.version !== undefined && data.version !== existing.version) {
    throw new AppError('VERSION_CONFLICT', 'Notification rule was modified by another request');
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.notificationRule.update({
      where: { id },
      data: {
        enabled: data.enabled !== undefined ? data.enabled : existing.enabled,
        severity: data.severity !== undefined ? data.severity : existing.severity,
        titleTemplate: data.titleTemplate !== undefined ? data.titleTemplate : existing.titleTemplate,
        bodyTemplate: data.bodyTemplate !== undefined ? data.bodyTemplate : existing.bodyTemplate,
        recipientSpec: data.recipientSpec !== undefined ? data.recipientSpec : existing.recipientSpec,
        groupWindowMinutes: data.groupWindowMinutes !== undefined ? data.groupWindowMinutes : existing.groupWindowMinutes,
        reminderHours: data.reminderHours !== undefined ? data.reminderHours : existing.reminderHours,
        version: { increment: 1 },
        updatedById: actorUserId,
      },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'NOTIFICATION_RULE_UPDATED',
      entityType: 'notification_rule',
      entityId: updated.id,
      before: { enabled: existing.enabled, severity: existing.severity },
      after: { enabled: updated.enabled, severity: updated.severity },
      ip,
      requestId,
    });
    return updated;
  });
}

async function purgeExpiredNotifications() {
  const settings = await getSettings();
  const retentionDays = Number(settings.notifications?.retentionDays || 180);
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);

  // Never purge unread CRITICAL notifications
  const deleted = await prisma.notification.deleteMany({
    where: {
      createdAt: { lt: cutoff },
      OR: [
        { readAt: { not: null } },
        { dismissedAt: { not: null } },
      ],
      NOT: {
        AND: [{ severity: 'CRITICAL' }, { readAt: null }],
      },
    },
  });

  return { purgedCount: deleted.count, retentionDays, cutoff: cutoff.toISOString() };
}

module.exports = {
  NOTIFICATION_CATEGORIES,
  ensureDefaultRules,
  dispatchPendingEvents,
  listNotifications,
  getUnreadCounts,
  markAsRead,
  markAllRead,
  dismissNotification,
  getPreferences,
  updatePreferences,
  listRules,
  updateRule,
  purgeExpiredNotifications,
};
