param([switch]$TestAudio, [switch]$Diagnose, [int]$Threshold = 55)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech

function Write-Line($text) { [Console]::WriteLine($text); [Console]::Out.Flush() }

if ($Diagnose) {
  # Everything a stuck wake word depends on, in one report the app can show.
  Write-Line "POWERSHELL $($PSVersionTable.PSVersion)"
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
  exit
}

$culture = [Globalization.CultureInfo]::GetCultureInfo('en-US')
try {
  $engine = [System.Speech.Recognition.SpeechRecognitionEngine]::new($culture)
} catch {
  Write-Line "ERROR No English (US) speech recognizer is installed. $($_.Exception.Message)"
  exit 1
}
$spec = Get-Content -Raw (Join-Path $PSScriptRoot 'wake.json') | ConvertFrom-Json
$phrases = [Collections.Generic.List[string]]::new()
foreach ($prefix in $spec.wake) { $phrases.Add($prefix) }
foreach ($cmd in $spec.commands.PSObject.Properties.Value) {
  foreach ($phrase in $cmd) {
    $phrases.Add($phrase)
    foreach ($prefix in $spec.wake) { if ($prefix -ne '') { $phrases.Add("$prefix $phrase") } }
  }
}
$grammar = [System.Speech.Recognition.GrammarBuilder]::new()
$grammar.Culture = $culture
$grammar.Append([System.Speech.Recognition.Choices]::new($phrases.ToArray()))
$engine.LoadGrammar([System.Speech.Recognition.Grammar]::new($grammar))
try {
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
      $r = $engine.Recognize([TimeSpan]::FromSeconds(5))
    } catch {
      Write-Line "ERROR Microphone input failed. $($_.Exception.Message)"
      exit 1
    }
    # Every attempt is reported with its confidence, so a wake word that never
    # matches can be told apart from a microphone that hears nothing at all.
    if ($null -ne $r -and $r.Text) {
      Write-Line ("HEARD {0}|{1:N2}" -f $r.Text, $r.Confidence)
      if ($r.Confidence -ge ($Threshold / 100)) { Write-Line "MATCH $($r.Text)" }
    }
  }
} catch {
  Write-Line "ERROR $($_.Exception.Message)"
  exit 1
} finally { $engine.Dispose() }
