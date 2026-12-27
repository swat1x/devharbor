import { stripVTControlCharacters } from 'node:util'

// The user reviews each log share. This is a second layer for common secrets, not a guarantee.
export function logExcerpt(raw, count, project) {
  const max = Math.min(250, Math.max(1, Number.isInteger(count) ? count : 80))
  const secrets = [
    ...new Set(project.services.flatMap((s) => Object.values(s.env || {})).filter((v) => v && v !== '***')),
  ].sort((a, b) => b.length - a.length)
  let text = stripVTControlCharacters(String(raw)).replace(/\r\n?/g, '\n').trimEnd()
  for (const secret of secrets) text = text.replaceAll(secret, '***')
  text = text
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi, '***')
    .replace(/(\b[a-z][\w+.-]{0,28}:\/\/)[^/\s@]+@/gi, '$1***@')
    .replace(/(\b(?:authorization|cookie|set-cookie)\s*:\s*)[^\n]+/gi, '$1***')
    .replace(/(\b(?:bearer|basic)\s+)[^\s,;]+/gi, '$1***')
    .replace(
      /(["']?\b[\w.-]{0,96}(?:token|secret|password|passwd|api[_-]?key|access[_-]?key|private[_-]?key)["']?\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s&,;]+)/gi,
      '$1***',
    )
    .replace(
      /\b(?:gh[pousr]_[\w-]{15,}|github_pat_[\w-]{16,}|sk-[\w-]{16,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)\b/g,
      '***',
    )
  const rows = text ? text.split('\n') : []
  const selected = rows.slice(-max).join('\n')
  return { text: selected.slice(-24000), truncated: rows.length > max || selected.length > 24000 }
}
