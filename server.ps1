# Server lokal kecil untuk Windows. Memakai PowerShell bawaan, tidak perlu instal apa pun.
param([int]$Port = 8765, [switch]$NoBrowser)
$root = [IO.Path]::GetFullPath($PSScriptRoot)
$sep = [IO.Path]::DirectorySeparatorChar
$types = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.mjs' = 'text/javascript; charset=utf-8'; '.wasm' = 'application/wasm' }
$url = "http://localhost:$Port/"
$server = New-Object System.Net.HttpListener
$server.Prefixes.Add($url)
try { $server.Start() } catch { Write-Host "Could not use port ${Port}: $($_.Exception.Message)"; exit 1 }
Write-Host "Air Guitar is running at $url"
Write-Host "Close this window to stop."
if (-not $NoBrowser) { Start-Process $url }
try {
  while ($server.IsListening) {
    $ctx = $server.GetContext()
    $res = $ctx.Response
    try {
      $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
      if ($rel -eq '') { $rel = 'index.html' }
      $file = [IO.Path]::GetFullPath([IO.Path]::Combine($root, $rel))
      if ($file.StartsWith($root + $sep) -and [IO.File]::Exists($file)) {
        $type = $types[[IO.Path]::GetExtension($file).ToLower()]
        if (-not $type) { $type = 'application/octet-stream' }
        $res.ContentType = $type
        $res.Headers.Add('Cache-Control', 'no-cache')
        $bytes = [IO.File]::ReadAllBytes($file)
        $res.ContentLength64 = $bytes.Length
        if ($ctx.Request.HttpMethod -ne 'HEAD') { $res.OutputStream.Write($bytes, 0, $bytes.Length) }
      } else { $res.StatusCode = 404 }
    } catch { Write-Host "Request failed: $($_.Exception.Message)" }
    finally { try { $res.Close() } catch { } }
  }
} finally { $server.Close() }
