$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.Streams.DataReader,Windows.Storage.Streams,ContentType=WindowsRuntime] | Out-Null

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function Await-Op($op, $resultType) {
  $task = $asTaskGeneric.MakeGenericMethod($resultType).Invoke($null, @($op))
  $task.Wait(3000) | Out-Null
  return $task.Result
}

function Await-Bool($op) {
  $task = $asTaskGeneric.MakeGenericMethod([bool]).Invoke($null, @($op))
  $task.Wait(3000) | Out-Null
  return [bool]$task.Result
}

$script:lastArtKey = ''
$script:lastArtData = ''

function Get-ArtDataUrl($props, $artKey) {
  if ($artKey -eq $script:lastArtKey -and $script:lastArtData) {
    return $script:lastArtData
  }
  $script:lastArtKey = $artKey
  $script:lastArtData = ''
  if ($null -eq $props.Thumbnail) { return '' }
  try {
    $stream = Await-Op ($props.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    if ($null -eq $stream -or $stream.Size -eq 0 -or $stream.Size -gt 1200000) { return '' }
    $size = [uint32]$stream.Size
    $reader = [Windows.Storage.Streams.DataReader]::new($stream.GetInputStreamAt(0))
    $loaded = Await-Op ($reader.LoadAsync($size)) ([uint32])
    $bytes = New-Object byte[] $loaded
    $reader.ReadBytes($bytes)
    $reader.Dispose()
    $stream.Dispose()
    $mime = if ($stream.ContentType) { $stream.ContentType } else { 'image/jpeg' }
    $script:lastArtData = "data:$mime;base64," + [Convert]::ToBase64String($bytes)
    return $script:lastArtData
  } catch {
    return ''
  }
}

$manager = $null
try {
  $manager = Await-Op ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
} catch {
  $manager = $null
}

function Get-MediaSnapshot($includeArt) {
  if ($null -eq $manager) {
    return @{ ok = $true; hasSession = $false; status = 'stopped'; title = ''; artist = ''; album = ''; app = ''; positionSec = 0; durationSec = 0; artwork = '' }
  }
  try {
    $session = $manager.GetCurrentSession()
    if ($null -eq $session) {
      $sessions = $manager.GetSessions()
      if ($sessions -and $sessions.Count -gt 0) { $session = $sessions[0] }
    }
    if ($null -eq $session) {
      return @{ ok = $true; hasSession = $false; status = 'stopped'; title = ''; artist = ''; album = ''; app = ''; positionSec = 0; durationSec = 0; artwork = '' }
    }

    $props = Await-Op ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
    $playback = $session.GetPlaybackInfo()
    $timeline = $session.GetTimelineProperties()
    $rawStatus = if ($playback) { $playback.PlaybackStatus.ToString().ToLowerInvariant() } else { 'stopped' }
    $normStatus = if ($rawStatus -eq 'playing') { 'playing' } elseif ($rawStatus -eq 'paused') { 'paused' } else { 'stopped' }
    $title = if ($props -and $props.Title) { [string]$props.Title } else { '' }
    $artist = if ($props -and $props.Artist) { [string]$props.Artist } else { '' }
    $album = if ($props -and $props.AlbumTitle) { [string]$props.AlbumTitle } else { '' }
    $app = if ($session.SourceAppUserModelId) { [string]$session.SourceAppUserModelId } else { '' }
    $pos = if ($timeline) { [math]::Round($timeline.Position.TotalSeconds, 1) } else { 0 }
    $dur = if ($timeline) { [math]::Round($timeline.EndTime.TotalSeconds, 1) } else { 0 }
    $artKey = "$app|$title|$artist|$album"
    $artwork = ''
    if ($includeArt -and $props) {
      $artwork = Get-ArtDataUrl $props $artKey
    } elseif ($artKey -eq $script:lastArtKey) {
      $artwork = $script:lastArtData
    }

    $controls = if ($playback) { $playback.Controls } else { $null }
    return @{
      ok = $true
      hasSession = $true
      status = $normStatus
      title = $title
      artist = $artist
      album = $album
      app = $app
      positionSec = $pos
      durationSec = $dur
      artwork = $artwork
      canPlayPause = if ($controls) { [bool]$controls.IsPlayPauseToggleEnabled -or [bool]$controls.IsPlayEnabled -or [bool]$controls.IsPauseEnabled } else { $true }
      canNext = if ($controls) { [bool]$controls.IsNextEnabled } else { $true }
      canPrevious = if ($controls) { [bool]$controls.IsPreviousEnabled } else { $true }
    }
  } catch {
    return @{ ok = $false; hasSession = $false; error = $_.Exception.Message }
  }
}

function Run-MediaCommand($cmd, $arg) {
  if ($null -eq $manager) { return @{ ok = $false; fallback = $true; error = 'no_manager' } }
  $session = $manager.GetCurrentSession()
  if ($null -eq $session) {
    $sessions = $manager.GetSessions()
    if ($sessions -and $sessions.Count -gt 0) { $session = $sessions[0] }
  }
  if ($null -eq $session) { return @{ ok = $false; fallback = $true; error = 'no_session' } }

  try {
    $done = $false
    switch ($cmd) {
      'play' { $done = Await-Bool ($session.TryPlayAsync()) }
      'pause' { $done = Await-Bool ($session.TryPauseAsync()) }
      'toggle' { $done = Await-Bool ($session.TryTogglePlayPauseAsync()) }
      'next' { $done = Await-Bool ($session.TrySkipNextAsync()) }
      'previous' { $done = Await-Bool ($session.TrySkipPreviousAsync()) }
      'stop' { $done = Await-Bool ($session.TryStopAsync()) }
      'seek' {
        $sec = [double]$arg
        $ticks = [long]([math]::Max(0, $sec) * 10000000)
        $done = Await-Bool ($session.TryChangePlaybackPositionAsync($ticks))
      }
      default { return @{ ok = $false; error = 'unknown_cmd' } }
    }
    return @{ ok = $done; fallback = (-not $done) }
  } catch {
    return @{ ok = $false; fallback = $true; error = $_.Exception.Message }
  }
}

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $trimmed = $line.Trim()
  if ($trimmed -eq 'exit') { break }
  if (-not $trimmed) { continue }
  $parts = $trimmed -split '\s+'
  $verb = $parts[0].ToLowerInvariant()
  if ($verb -eq 'status') {
    $res = Get-MediaSnapshot $true
  } elseif ($verb -eq 'quick') {
    $res = Get-MediaSnapshot $false
  } else {
    $arg = if ($parts.Length -ge 2) { $parts[1] } else { '' }
    $res = Run-MediaCommand $verb $arg
  }
  [Console]::Out.WriteLine(($res | ConvertTo-Json -Compress -Depth 3))
  [Console]::Out.Flush()
}
