function parsePagination(query = {}, allowedSortFields = ['createdAt'], defaultSort = '-createdAt') {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const rawSize = Number.parseInt(query.pageSize, 10) || 25;
  const pageSize = Math.min(100, Math.max(1, rawSize));
  const skip = (page - 1) * pageSize;

  const rawSort = typeof query.sort === 'string' && query.sort.trim() ? query.sort.trim() : defaultSort;
  const dir = rawSort.startsWith('-') ? 'desc' : 'asc';
  const field = rawSort.replace(/^-/, '');
  const sortField = allowedSortFields.includes(field) ? field : allowedSortFields[0];

  const q = typeof query.q === 'string' ? query.q.trim() : '';

  return {
    page,
    pageSize,
    skip,
    take: pageSize,
    orderBy: { [sortField]: dir },
    q,
  };
}

module.exports = { parsePagination };
