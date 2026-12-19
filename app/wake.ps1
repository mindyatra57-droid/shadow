param(
  [switch]$TestAudio,
  [switch]$Diagnose,
  [int]$Threshold = 0,
  [int]$Seconds = 2
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech

function Write-Line($text) { [Console]::WriteLine($text); [Console]::Out.Flush() }

$spec = Get-Content -Raw (Join-Path $PSScriptRoot 'wake.json') | ConvertFrom-Json

# How sure the recogniser has to be. The app keeps the same numbers in
# wake.js and checks them again, so this file only has to report what it heard
# and how sure it was.
function Setting($name, $fallback) {
  if ($null -eq $spec.confidence) { return $fallback }
  $value = $spec.confidence.$name
  if ($null -eq $value) { return $fallback }
  return [double]$value
}
$wakeSure = Setting 'wake' 0.72
$variantSure = Setting 'variant' 0.85
$commandSure = Setting 'command' 0.58
if ($Threshold -gt 0) { $commandSure = $Threshold / 100 }

# A phrase is only reported once it clears the surety its own kind needs.
$needed = @{}
foreach ($prefix in $spec.wake) {
  if ($prefix -eq 'shadow') { $needed[$prefix] = $wakeSure } else { $needed[$prefix] = $variantSure }
}
$phrases = [Collections.Generic.List[string]]::new()
foreach ($prefix in $spec.wake) { $phrases.Add($prefix) }
# Words that only sound like the name. In the grammar they give a similar sound
# somewhere else to land, so it stops arriving as "shadow".
if ($null -ne $spec.ignore) {
  foreach ($word in $spec.ignore) {
    $phrases.Add($word)
    if (-not $needed.ContainsKey($word)) { $needed[$word] = $variantSure }
  }
}
foreach ($cmd in $spec.commands.PSObject.Properties.Value) {
  foreach ($phrase in $cmd) {
    $phrases.Add($phrase)
    if (-not $needed.ContainsKey($phrase)) { $needed[$phrase] = $commandSure }
    foreach ($prefix in $spec.wake) {
      if ($prefix -ne '') {
        $joined = "$prefix $phrase"
        $phrases.Add($joined)
        if (-not $needed.ContainsKey($joined)) { $needed[$joined] = $commandSure }
      }
    }
  }
}

function New-Engine {
  $culture = [Globalization.CultureInfo]::GetCultureInfo('en-US')
  $engine = [System.Speech.Recognition.SpeechRecognitionEngine]::new($culture)
  $grammar = [System.Speech.Recognition.GrammarBuilder]::new()
  $grammar.Culture = $culture
  $grammar.Append([System.Speech.Recognition.Choices]::new($phrases.ToArray()))
  $engine.LoadGrammar([System.Speech.Recognition.Grammar]::new($grammar))
  return $engine
}

# Each setting is optional on a given recogniser, so one that refuses it must
# not stop the rest.
function Try-Setting($engine, $name, $value) {
  try { $engine.UpdateRecognizerSetting($name, $value) } catch { }
}

if ($Diagnose) {
  # Everything a stuck wake word depends on, in one report the app can show.
  Write-Line "POWERSHELL $($PSVersionTable.PSVersion)"
  Write-Line ("THRESHOLD wake {0:N2} variant {1:N2} command {2:N2}" -f $wakeSure, $variantSure, $commandSure)
  try {
    $installed = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
    foreach ($r in $installed) {
      Write-Line "RECOGNIZER $($r.Culture.Name) $($r.Name)"
    }
    if (-not $installed) { Write-Line "RECOGNIZER none" }
  } catch { Write-Line "RECOGNIZER error $($_.Exception.Message)" }
  try {
    $en = [Globalization.CultureInfo]::GetCultureInfo('en-US')
    $probe = [System.Speech.Recognition.SpeechRecognitionEngine]::new($en)
    Write-Line "CULTURE en-US ok"
    $probe.Dispose()
  } catch { Write-Line "CULTURE en-US missing $($_.Exception.Message)" }
  try {
    $probe = [System.Speech.Recognition.SpeechRecognitionEngine]::new([Globalization.CultureInfo]::GetCultureInfo('en-US'))
    $probe.SetInputToDefaultAudioDevice()
    Write-Line "MICROPHONE ok"
    $probe.Dispose()
  } catch { Write-Line "MICROPHONE error $($_.Exception.Message)" }
  # A microphone that opens but hears nothing is the usual far-mic or fan-noise
  # case, and it looks exactly like a wake word that never matches. Six seconds
  # of listening tells the two apart.
  try {
    $probe = New-Engine
    $probe.SetInputToDefaultAudioDevice()
    Try-Setting $probe 'AdaptationOn' 1
    Try-Setting $probe 'BabbleTimeout' 60000
    $attempts = 0
    $heard = 0
    $best = 0.0
    $until = [DateTime]::UtcNow.AddSeconds(6)
    while ([DateTime]::UtcNow -lt $until) {
      $attempts += 1
      try { $r = $probe.Recognize([TimeSpan]::FromSeconds(2)) } catch { $r = $null }
      if ($null -ne $r -and $r.Text) {
        $heard += 1
        if ($r.Confidence -gt $best) { $best = $r.Confidence }
        Write-Line ("HEARD {0}|{1:N2}" -f $r.Text, $r.Confidence)
      }
    }
    $probe.Dispose()
    Write-Line ("LISTEN attempts {0} heard {1} best {2:N2}" -f $attempts, $heard, $best)
    if ($heard -eq 0) {
      Write-Line "VERDICT no speech reached the recogniser: check the microphone, its distance and the background noise"
    } elseif ($best -lt $commandSure) {
      Write-Line "VERDICT speech was heard but only faintly: move closer or lower the background noise"
    } else {
      Write-Line "VERDICT the microphone is being heard clearly"
    }
  } catch { Write-Line "LISTEN error $($_.Exception.Message)" }
  exit
}

try {
  $engine = New-Engine
} catch {
  Write-Line "ERROR No English (US) speech recognizer is installed. $($_.Exception.Message)"
  exit 1
}

try {
  # Speaker adaptation learns the voice of whoever talks most, which is what a
  # far microphone needs. Babble keeps listening through a fan instead of
  # giving up on the first noisy second.
  Try-Setting $engine 'AdaptationOn' 1
  Try-Setting $engine 'BabbleTimeout' 60000
  Try-Setting $engine 'InitialSilenceTimeout' 5000
  Try-Setting $engine 'EndSilenceTimeout' 300
  if ($TestAudio) {
    $voice = [System.Speech.Synthesis.SpeechSynthesizer]::new()
    foreach ($text in 'shadow', 'shadow open notepad', 'open calculator', 'stop') {
      $stream = [IO.MemoryStream]::new()
      $voice.SetOutputToWaveStream($stream)
      $voice.Speak($text)
      $voice.SetOutputToNull()
      $stream.Position = 0
      $engine.SetInputToWaveStream($stream)
      $r = $engine.Recognize()
      Write-Line "$text => $($r.Text) $($r.Confidence)"
      $engine.SetInputToNull()
      $stream.Dispose()
    }
    $voice.Dispose()
    exit
  }
  $engine.SetInputToDefaultAudioDevice()
  Write-Line 'READY'
  while ($true) {
    try {
      # A short window keeps a noisy patch from swallowing a whole sentence.
      $r = $engine.Recognize([TimeSpan]::FromSeconds($Seconds))
    } catch {
      # Babble and silence are not failures: the next window hears the same
      # microphone. Only a device that has gone away ends the loop.
      if ($_.Exception -is [System.InvalidOperationException]) { continue }
      Write-Line "ERROR Microphone input failed. $($_.Exception.Message)"
      exit 1
    }
    # Every attempt is reported with its confidence, so a wake word that never
    # matches can be told apart from a microphone that hears nothing at all.
    if ($null -ne $r -and $r.Text) {
      Write-Line ("HEARD {0}|{1:N2}" -f $r.Text, $r.Confidence)
      $need = $commandSure
      if ($needed.ContainsKey($r.Text)) { $need = $needed[$r.Text] }
      if ($r.Confidence -ge $need) { Write-Line ("MATCH {0}|{1:N2}" -f $r.Text, $r.Confidence) }
    }
  }
} catch {
  Write-Line "ERROR $($_.Exception.Message)"
  exit 1
} finally { $engine.Dispose() }
