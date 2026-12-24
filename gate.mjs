// Fetches with git through a gate that shuts. Stopping git itself leaves its helpers running on Windows, and what they were
// sent keeps coming. Here every byte passes through this process: when it has been too much or too long, the line is cut and
// git gives up by itself.
import { spawn } from 'node:child_process'
import { connect, createServer } from 'node:net'

/** args: for git. most: bytes that may come in. ms: how long it may take. Resolves when git is done, and rejects with why it is not. */
export async function through(args, { cwd, env, host, most, ms }) {
  const lines = new Set()
  let came = 0, shut = null
  const cut = why => { shut ??= why; for (const l of lines) l.destroy() }
  const gate = createServer(git => {
    if (shut) return git.destroy()
    lines.add(git); git.on('error', () => {}).on('close', () => lines.delete(git))
    git.once('data', first => {
      if (!first.toString('latin1').startsWith(`CONNECT ${host}:443 HTTP/1.`)) return git.destroy()   // nowhere else
      const out = connect(443, host, () => { git.write('HTTP/1.1 200 OK\r\n\r\n'); git.pipe(out); out.pipe(git) })
      lines.add(out); out.on('data', d => { if ((came += d.length) > most) cut(`more than ${most >> 20} MB came`) })
      out.on('error', () => git.destroy()).on('close', () => { lines.delete(out); git.destroy() }); git.on('close', () => out.destroy())
    })
  })
  await new Promise((ok, no) => gate.once('error', no).listen(0, '127.0.0.1', ok))
  const clock = setTimeout(() => cut(`it took longer than ${ms / 1000} seconds`), ms)
  try {
    await new Promise((ok, no) => {
      const git = spawn('git', ['-c', `http.proxy=http://127.0.0.1:${gate.address().port}`, ...args], { cwd, env, stdio: ['ignore', 'ignore', 'pipe'] })
      let said = ''
      git.stderr.on('data', d => { if (said.length < 4000) said += d })
      git.on('error', no).on('close', code => shut ? no(new Error(`git fetch was cut off: ${shut}`)) : code ? no(new Error(`git fetch: ${said.trim()}`)) : ok())
    })
  } finally { clearTimeout(clock); cut('done'); gate.close() }
}
