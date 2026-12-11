/**
 * Virus scanning hook before storing uploaded file buffers.
 * Replace with ClamAV / cloud AV integration in production.
 */
async function scanFileBuffer(_buffer, _meta) {
  return { clean: true, engine: 'stub-noop' };
}

module.exports = { scanFileBuffer };
