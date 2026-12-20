// Server-side authorization remains authoritative. Drop stale admin views too.
let pending = false
async function checkAdmin() {
  if (pending) return
  pending = true
  try {
    const response = await fetch('/cube/admin-status', { cache: 'no-store', redirect: 'manual' })
    if (response.status === 401 || response.status === 403) {
      window.location.replace('/project')
    }
  } catch {
    // Retry on the next tick.
  } finally {
    pending = false
  }
}
window.setInterval(checkAdmin, 5000)
window.addEventListener('pageshow', checkAdmin)
