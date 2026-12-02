const TARGET_ID = '@deepseek-ai/dsh-client-ui-layout'
const SOURCE_ID = 'dshm-v10-pending-alpha3'
const MODE = 'pending'
const INVALID_REV = 'dshm-v10-import-invalid-rev'

export const name = SOURCE_ID
export const inject = ['clientModules']

function warn(ctx, message) {
  if (ctx.logger && typeof ctx.logger.warn === 'function') {
    ctx.logger.warn(`[${SOURCE_ID}] ${message}`)
  }
}

function withRevision(url, revision) {
  const encoded = encodeURIComponent(revision)
  if (/([?&]rev=)[^&]*/.test(url)) {
    return url.replace(/([?&]rev=)[^&]*/, `$1${encoded}`)
  }
  return `${url}${url.includes('?') ? '&' : '?'}rev=${encoded}`
}

/*
 * A combo script executes every factory in the original combo, even when its
 * descriptor no longer lists a row. Isolate every survivor of an affected
 * combo so the original required-entry factory cannot arrive behind our back.
 */
function removeAffectedBatches(graph, removedIds) {
  const affected = new Set()
  for (const batch of graph.batches) {
    if (!batch.entries.some(id => removedIds.has(id))) continue
    if (batch.phase === 'bootstrap') {
      throw new Error('refusing to rewrite a bootstrap batch')
    }
    for (const id of batch.entries) affected.add(id)
  }

  for (const row of graph.entries) {
    if (!affected.has(row.id) || removedIds.has(row.id)) continue
    row.isolation = row.isolation === 'style' ? 'scriptandstyle' : 'script'
    delete row.immediately
  }

  graph.batches = graph.batches.filter(
    batch => !batch.entries.some(id => removedIds.has(id)),
  )
}

function rewriteGraph(graph) {
  if (!graph || !Array.isArray(graph.entries) || !Array.isArray(graph.batches)) {
    return 'boot graph has an unexpected shape'
  }
  const source = graph.entries.find(row => row.id === SOURCE_ID)
  const target = graph.entries.find(row => row.id === TARGET_ID)
  if (!source) return `source row ${SOURCE_ID} is absent`
  if (!target) return `required row ${TARGET_ID} is absent`
  if (typeof source.url !== 'string' || typeof source.rev !== 'string') {
    return 'source row has no usable single-resource URL/revision'
  }

  const sourceUrl = source.url
  const sourceRev = source.rev
  removeAffectedBatches(graph, new Set([SOURCE_ID, TARGET_ID]))

  // The source package remains installed and its artifact remains served by
  // the real Host registry. Only this response's graph clone loses the row.
  graph.entries = graph.entries.filter(row => row.id !== SOURCE_ID)

  target.isolation = 'script'
  delete target.immediately
  delete target.inject
  delete target.external

  if (MODE === 'import') {
    target.url = withRevision(sourceUrl, INVALID_REV)
    target.rev = INVALID_REV
  } else {
    target.url = sourceUrl
    target.rev = sourceRev
  }
  graph.rev = `${graph.rev}:${SOURCE_ID}`
  return null
}

export function apply(ctx) {
  // clientModules registers its own listener during service construction.
  // Requiring that service makes this listener run after its graph row exists.
  ctx.on('webserver/index-inject', table => {
    try {
      const injection = table.find(
        row => row && row.kind === 'global' && row.name === '__DSH_BOOT__',
      )
      if (!injection) {
        warn(ctx, '__DSH_BOOT__ injection is absent; fault not triggered')
        return
      }

      // Never mutate clientModules' live composed graph. Rewrite only a
      // response-local, JSON-only clone and leave all core files untouched.
      const graph = JSON.parse(JSON.stringify(injection.value))
      const problem = rewriteGraph(graph)
      if (problem) {
        warn(ctx, `${problem}; fault not triggered`)
        return
      }
      injection.value = graph
    } catch (error) {
      warn(ctx, `graph rewrite aborted: ${String(error)}`)
    }
  })
}
