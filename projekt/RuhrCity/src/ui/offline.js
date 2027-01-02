// Erzeugt im Browser eine eigenstaendige Offline-Kopie von RuhrCity.html:
// CSS, Daten-Assets und alle ES-Module werden in eine einzelne HTML-Datei eingebettet.
// Die Module werden dabei als Data-URLs ueber eine Importmap geladen.
const MODULE_TAG = /<script type="module" src="src\/main\.js"><\/script>/

function base64Utf8(text) {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

function dataUrl(source) {
  return 'data:text/javascript;charset=utf-8;base64,' + base64Utf8(source)
}

async function fetchText(url) {
  const res = await fetch(url)
  if (!res.ok) throw new Error('Offline-Download: ' + url + ' konnte nicht geladen werden (' + res.status + ')')
  return res.text()
}

async function bundleModules(entryUrl) {
  const sources = new Map()
  const queue = [entryUrl]
  const importRe = /(from\s*|import\s*)(['"])(\.\.?\/[^'"]+)\2/g

  while (queue.length) {
    const url = queue.shift()
    if (sources.has(url)) continue
    const code = await fetchText(url)
    sources.set(url, code)
    let m
    importRe.lastIndex = 0
    while ((m = importRe.exec(code))) queue.push(new URL(m[3], url).href)
  }

  const imports = {}
  for (const [url, code] of sources) {
    const key = '@ruhr' + new URL(url).pathname
    const rewritten = code.replace(importRe, (all, prefix, quote, spec) => {
      const dep = new URL(spec, url).href
      return prefix + quote + '@ruhr' + new URL(dep).pathname + quote
    })
    imports[key] = dataUrl(rewritten)
  }
  return { imports, entry: '@ruhr' + new URL(entryUrl).pathname }
}

export function prepareOfflineDownload() {
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return
  const snapshot = '<!doctype html>\n' + document.documentElement.outerHTML
  const anchor = document.getElementById('offline')
  if (!anchor) return
  const pageUrl = location.href.split('#')[0]

  const task = (async () => {
    let html = snapshot
    // Stylesheets einbetten
    const cssRe = /<link rel="stylesheet" href="([^"]+)">/g
    let m
    while ((m = cssRe.exec(snapshot))) {
      const href = m[1]
      const css = await fetchText(new URL(href, pageUrl))
      html = html.replace(m[0], '<style>\n' + css + '\n</style>')
    }
    // Klassische Daten-Assets einbetten
    const assetRe = /<script src="(assets\/[^"]+)"><\/script>/g
    while ((m = assetRe.exec(snapshot))) {
      const src = m[1]
      const code = await fetchText(new URL(src, pageUrl))
      html = html.replace(m[0], '<script>\n' + code + '\n</script>')
    }
    // ES-Module als Data-URLs mit Importmap einbetten
    const { imports, entry } = await bundleModules(new URL('src/main.js', pageUrl).href)
    const moduleBlock = '<script type="importmap">' + JSON.stringify({ imports }) + '</script>\n'
      + '<script type="module">import ' + JSON.stringify(entry) + ';</script>'
    html = html.replace(MODULE_TAG, moduleBlock)
    return new Blob([html], { type: 'text/html;charset=utf-8' })
  })()

  task.then(blob => {
    const url = URL.createObjectURL(blob)
    anchor.href = url
  }).catch(err => {
    // Ohne vollstaendige Dateien bleibt der Download-Link auf die aktuelle Seite gesetzt.
    console.warn('Offline-Download konnte nicht vorbereitet werden; Link verweist auf diese Seite.', err)
    anchor.href = pageUrl
  })
}
