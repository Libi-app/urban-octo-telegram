/* Libi feature module: "Libi offline" download (roadmap Phase 1 · Part 4).
   Builds a zip in the browser from Libi's own files (the same list the service worker saves for offline use), plus small
   launchers that serve the folder to the browser at http://localhost:8737 — browsers block Libi's modules, workers and engine
   files when a page is opened straight from a folder (file://), so a tiny local server is needed. It uses only what the
   computer already has: PowerShell on Windows, Python 3 (or PHP / Ruby) on Mac and Linux.
   Optionally includes the library as library.a3dlib; the local copy offers to restore it the first time it opens.
   Loaded on demand from Settings → Offline. */
let X = null;
export const PORT = 8737;

const BAT = `@echo off\r
title Libi\r
cd /d "%~dp0"\r
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0libi-server.ps1"\r
if errorlevel 1 pause\r
`;

const PS1 = `# Libi offline: serves the "libi" folder to your browser at http://localhost:${PORT}/ (only this computer can reach it).
# Close this window to stop Libi.
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'libi'))
$url = 'http://localhost:${PORT}/'
$open = 'http://localhost:${PORT}/?offline=1'
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($url)
try { $listener.Start() }
catch {
  Write-Host "Port ${PORT} is already in use - Libi may already be running. Opening it in your browser."
  Start-Process $open
  exit 0
}
Write-Host ''
Write-Host '  Libi is running at' $url
Write-Host '  Keep this window open while you use Libi. Close it to stop Libi.'
Write-Host ''
Start-Process $open
$types = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.mjs' = 'text/javascript; charset=utf-8';
  '.json' = 'application/json'; '.webmanifest' = 'application/manifest+json'; '.wasm' = 'application/wasm'; '.png' = 'image/png';
  '.css' = 'text/css; charset=utf-8'; '.txt' = 'text/plain; charset=utf-8'; '.a3dlib' = 'application/octet-stream' }
while ($listener.IsListening) {
  try { $ctx = $listener.GetContext() } catch { break }
  $res = $ctx.Response
  try {
    $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
    if ($rel -eq '') { $rel = 'index.html' }
    $full = [IO.Path]::GetFullPath((Join-Path $root $rel))
    if (-not $full.StartsWith($root + [IO.Path]::DirectorySeparatorChar) -or -not (Test-Path -LiteralPath $full -PathType Leaf)) {
      $res.StatusCode = 404
    } else {
      $ext = [IO.Path]::GetExtension($full).ToLower()
      if ($types.ContainsKey($ext)) { $res.ContentType = $types[$ext] } else { $res.ContentType = 'application/octet-stream' }
      $res.AddHeader('Cache-Control', 'no-cache')
      $bytes = [IO.File]::ReadAllBytes($full)
      $res.ContentLength64 = $bytes.Length
      if ($ctx.Request.HttpMethod -ne 'HEAD') { $res.OutputStream.Write($bytes, 0, $bytes.Length) }
    }
  } catch { try { $res.StatusCode = 500 } catch {} }
  finally { try { $res.Close() } catch {} }
}
`;

const SH = `#!/bin/sh
# Libi offline: serves the "libi" folder to your browser at http://127.0.0.1:${PORT}/ (only this computer can reach it).
# Press Ctrl+C (or close this window) to stop Libi.
cd "$(dirname "$0")/libi" || exit 1
URL="http://127.0.0.1:${PORT}/"; OPEN="${URL}?offline=1"
open_url() { ( sleep 1; if [ "$(uname)" = "Darwin" ]; then open "$OPEN"; elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$OPEN" >/dev/null 2>&1; fi ) & }
echo ""; echo "  Libi is running at $URL"; echo "  Keep this window open while you use Libi. Press Ctrl+C to stop it."; echo ""
if command -v python3 >/dev/null 2>&1; then open_url; exec python3 -m http.server ${PORT} --bind 127.0.0.1
elif command -v php >/dev/null 2>&1; then open_url; exec php -S 127.0.0.1:${PORT}
elif command -v ruby >/dev/null 2>&1; then open_url; exec ruby -run -e httpd . -p ${PORT} -b 127.0.0.1
else
  echo "Libi needs Python 3 to run offline on this computer, and it wasn't found."
  echo "On a Mac, run:  xcode-select --install   (this installs Python 3), then open this file again."
  read -r _
fi
`;

const README = (rel, withLib) => `LIBI OFFLINE  (release ${rel})
================================

Libi runs entirely on this computer from this folder. No internet or website is needed.

WINDOWS
  Double-click "Start Libi (Windows).bat".
  A small window opens and Libi opens in your browser. Keep the window open while you use Libi,
  and close it to stop Libi.
  If Windows shows "Windows protected your PC", click "More info" and then "Run anyway".
  The launcher is a plain text file, so you can open it in Notepad to see exactly what it does.

MAC
  Right-click "Start Libi (Mac).command", choose Open, then Open again (only needed the first time).
  It needs Python 3. If it isn't there, the window explains how to add it.

LINUX
  Run "Start Libi (Mac).command" from a terminal. It works on Linux too.

WHY A LAUNCHER?
  Browsers block Libi's 3D engine and file readers when a page is opened straight from a folder.
  The launcher shares this folder with your own browser at http://localhost:${PORT}/.
  Only this computer can reach it.

YOUR LIBRARY
  A copy opened this way keeps its own library, separate from the website's.
${withLib ? `  Your library was included (libi/library.a3dlib). Libi offers to restore it the first time it opens.\n` : `  To bring your models over, use Settings > Library backup on the website, then Settings > Restore here.\n`}
Use Chrome or Edge for the best results (WebGPU). Other browsers use the WebGL engine.
`;

export function mount(ctx) {
  X = ctx;
  return {
    /* Build "Libi offline.zip". progress(text) reports what is happening. Returns { blob, files, bytes }. */
    async build({ includeLibrary = false, progress = () => {} } = {}) {
      const { zipSync, strToU8 } = await import('../vendor/three/examples/jsm/libs/fflate.module.js');
      progress('Reading the file list…');
      const list = await (await fetch('precache.json', { cache: 'no-cache' })).json();
      const names = [...list.app.filter(f => f !== './'), ...list.lib, 'sw.js', 'precache.json', 'version.json'];
      const files = {}; let n = 0, bytes = 0;
      const one = async f => {
        const r = await fetch(f, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${f} could not be read (${r.status})`);
        const u8 = new Uint8Array(await r.arrayBuffer()); files['Libi/libi/' + f] = [u8, { level: /\.(png|wasm)$/.test(f) ? 0 : 6 }]; bytes += u8.length;
        if (++n % 8 === 0) progress(`Collecting files… ${n} of ${names.length}`);
      };
      const queue = names.slice(); await Promise.all([0, 1, 2, 3].map(async () => { while (queue.length) await one(queue.shift()); }));
      if (includeLibrary) {
        progress('Adding your library…');
        const lib = await X.backupBlob(true);
        if (lib) { const u8 = new Uint8Array(await lib.arrayBuffer()); files['Libi/libi/library.a3dlib'] = [u8, { level: 0 }]; bytes += u8.length; }
      }
      const rel = (document.querySelector('meta[name=release]') || {}).content || '';
      const exec = { os: 3, attrs: 0o755 << 16 };   /* Mac / Linux: launcher is executable (fflate's usual UNIX permission value) */
      files['Libi/Start Libi (Windows).bat'] = [strToU8(BAT), {}];
      files['Libi/libi-server.ps1'] = [strToU8(PS1.replace(/\n/g, '\r\n')), {}];
      files['Libi/Start Libi (Mac).command'] = [strToU8(SH), exec];
      files['Libi/README.txt'] = [strToU8(README(rel, !!files['Libi/libi/library.a3dlib']).replace(/\n/g, '\r\n')), {}];
      progress('Packing the zip…'); await new Promise(r => setTimeout(r, 30));
      const zip = zipSync(files);
      return { blob: new Blob([zip], { type: 'application/zip' }), files: Object.keys(files).length, bytes, zipBytes: zip.length };
    },
  };
}
