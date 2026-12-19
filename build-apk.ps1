# Builds Perfect Earth, signed with the release key, with the maps in this folder's maps\.
#   .\build-apk.ps1             for phones and handhelds (arm64)
#   .\build-apk.ps1 -Emulator   for the Android emulator (x86_64)
#   .\build-apk.ps1 -NoMaps     the public build for GitHub: no maps inside
#   .\build-apk.ps1 -Vulkan     Perfect Earth Vulkan, its own app (needs build-shaderc-android.ps1 run once)
# Needs signing\perfect-earth-release.jks and signing\keystore.properties (the password; never backed up or sent).
param([switch]$Emulator, [switch]$NoMaps, [switch]$Vulkan)
$ErrorActionPreference = 'Stop'
$abi = if ($Emulator) { 'x86_64' } else { 'arm64-v8a' }
if (-not (Test-Path "$PSScriptRoot\signing\keystore.properties")) { throw 'signing\keystore.properties is missing: the APK would not be signed' }
$jdk = Get-ChildItem 'C:\Program Files\Eclipse Adoptium' -Directory -Filter 'jdk-17*' | Select-Object -Last 1
if ($jdk) { $env:JAVA_HOME = $jdk.FullName }
# Packaging over an old APK leaves the old contents in it as dead space
Remove-Item -Recurse -Force "$PSScriptRoot\app\app\build\outputs\apk", "$PSScriptRoot\app\app\build\intermediates\apk", "$PSScriptRoot\app\app\build\intermediates\incremental\packageRelease" -ErrorAction SilentlyContinue
Push-Location "$PSScriptRoot\app"
# Gradle and javac print notes on stderr; under 'Stop', PowerShell would take the first as a failure
try { $ErrorActionPreference = 'Continue'; $extra = @(); if ($NoMaps) { $extra += '-PnoMaps' }; if ($Vulkan) { $extra += '-Pvulkan' }; & .\gradlew.bat assembleRelease "-Pabis=$abi" @extra --console=plain; if ($LASTEXITCODE) { throw "Build failed ($LASTEXITCODE)" } }
finally { Pop-Location }
New-Item -ItemType Directory -Force "$PSScriptRoot\out" | Out-Null
$name = "PerfectEarth-0.5.1" + $(if ($Vulkan) { "-vulkan" } else { "" }) + $(if ($NoMaps) { "-public" } else { "" }) + "-$abi.apk"
$apk = "$PSScriptRoot\out\$name"
Copy-Item "$PSScriptRoot\app\app\build\outputs\apk\release\app-release.apk" $apk -Force
Write-Host "Done: $apk"
