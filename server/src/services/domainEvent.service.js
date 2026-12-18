const { prisma } = require('../lib/prisma');

const DOMAIN_EVENT_TYPES = {
  PURCHASE_SUBMITTED: 'PURCHASE_SUBMITTED',
  PURCHASE_APPROVAL_PENDING: 'PURCHASE_APPROVAL_PENDING',
  PURCHASE_APPROVED: 'PURCHASE_APPROVED',
  PURCHASE_REJECTED: 'PURCHASE_REJECTED',
  PURCHASE_RETURNED_FOR_CHANGES: 'PURCHASE_RETURNED_FOR_CHANGES',
  PURCHASE_CANCELLED: 'PURCHASE_CANCELLED',
  DUPLICATE_PURCHASE_SUSPECTED: 'DUPLICATE_PURCHASE_SUSPECTED',

  PURCHASE_RETURN_SUBMITTED: 'PURCHASE_RETURN_SUBMITTED',
  PURCHASE_RETURN_APPROVAL_PENDING: 'PURCHASE_RETURN_APPROVAL_PENDING',
  PURCHASE_RETURN_APPROVED: 'PURCHASE_RETURN_APPROVED',
  PURCHASE_RETURN_REJECTED: 'PURCHASE_RETURN_REJECTED',
  PURCHASE_RETURN_RETURNED_FOR_CHANGES: 'PURCHASE_RETURN_RETURNED_FOR_CHANGES',
  PURCHASE_RETURN_CANCELLED: 'PURCHASE_RETURN_CANCELLED',
};

/**
 * Transactional outbox writer: inserts a domain event inside the caller's transaction
 * so rollbacks leave zero orphaned events. Delivered asynchronously by M8 later.
 */
async function emitDomainEvent(tx, { type, entityType, entityId, payload = {} }) {
  const client = tx || prisma;
  return client.domainEvent.create({
    data: {
      type: String(type),
      entityType: String(entityType),
      entityId: String(entityId),
      payload,
    },
  });
}

module.exports = {
  DOMAIN_EVENT_TYPES,
  emitDomainEvent,
};
