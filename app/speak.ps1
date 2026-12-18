param([string]$Emotion = '')
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Speech
$s = [System.Speech.Synthesis.SpeechSynthesizer]::new()
# Same voice as before. Only the delivery changes, and only when the model asks
# for a feeling. An unknown or missing emotion keeps the plain, flat reading.
$delivery = @{
  neutral = @{ rate = '0%';   pitch = '0%';   volume = '100' }
  warm    = @{ rate = '-4%';  pitch = '+3%';  volume = '100' }
  happy   = @{ rate = '+6%';  pitch = '+8%';  volume = '100' }
  excited = @{ rate = '+10%'; pitch = '+12%'; volume = '100' }
  calm    = @{ rate = '-8%';  pitch = '-2%';  volume = '95'  }
  serious = @{ rate = '-6%';  pitch = '-6%';  volume = '100' }
  sad     = @{ rate = '-10%'; pitch = '-8%';  volume = '90'  }
  playful = @{ rate = '+8%';  pitch = '+10%'; volume = '100' }
}
try {
  $text = [Console]::In.ReadToEnd()
  $p = $null
  if ($Emotion) { $p = $delivery[$Emotion.ToLower()] }
  if ($p -and $text) {
    $escaped = [System.Security.SecurityElement]::Escape($text)
    $ssml = "<speak version='1.0' xml:lang='en-US'><prosody rate='$($p.rate)' pitch='$($p.pitch)' volume='$($p.volume)'>$escaped</prosody></speak>"
    try { $s.SpeakSsml($ssml) } catch { $s.Speak($text) }
  } else {
    $s.Speak($text)
  }
} finally { $s.Dispose() }
