# Builds shaderc for Android arm64 into shaderc-android\, for the Vulkan edition (build-apk.ps1 -Vulkan).
#   .\build-shaderc-android.ps1            (about 15 minutes; once is enough)
#   .\build-shaderc-android.ps1 -Out D:\x  somewhere else
# From the NDK's own sources/third_party/shaderc. make cannot work in a path with spaces or brackets,
# so it builds in a short folder under %TEMP% and copies the result here.
param([string]$Out = "$PSScriptRoot\shaderc-android", [string]$Ndk = "$env:LOCALAPPDATA\Android\Sdk\ndk\27.0.12077973")
$ErrorActionPreference = 'Stop'
$src = "$Ndk\sources\third_party\shaderc"
if (-not (Test-Path "$src\Android.mk")) { throw "No shaderc sources in $src" }
$bin = "$Ndk\toolchains\llvm\prebuilt\windows-x86_64\bin"
$work = Join-Path $env:TEMP 'pe-shaderc'
if ($work -match '[ ()]') { throw "The temp folder $work has a space or bracket in it; set TEMP to a short path" }

Push-Location $src
try {
    # Every part compiles; the NDK's own last step (one archive from an MRI script) fails on Windows, so it is done below
    $ErrorActionPreference = 'Continue'
    & "$Ndk\ndk-build.cmd" NDK_PROJECT_PATH=. APP_BUILD_SCRIPT=Android.mk APP_STL=c++_static APP_ABI=arm64-v8a `
        APP_PLATFORM=android-26 "NDK_OUT=$work\obj" "NDK_LIBS_OUT=$work\libs" -j $env:NUMBER_OF_PROCESSORS libshaderc_combined
    $ErrorActionPreference = 'Stop'
} finally { Pop-Location }

Write-Host 'An error from Android.mk:77 above is expected on Windows: the archives are combined here instead.'
$obj = "$work\obj\local\arm64-v8a"
$parts = 'libshaderc.a', 'libshaderc_util.a', 'libglslang.a', 'libOSDependent.a', 'libOGLCompiler.a', 'libHLSL.a',
         'libSPIRV.a', 'libSPIRV-Tools-opt.a', 'libSPIRV-Tools.a'
foreach ($p in $parts) { if (-not (Test-Path "$obj\$p")) { throw "shaderc did not build: $p is missing" } }
$mri = @('create libshaderc_combined.a') + ($parts | ForEach-Object { "addlib $_" }) + @('save', 'end')
Push-Location $obj
try {
    Remove-Item libshaderc_combined.a -ErrorAction SilentlyContinue
    $mri -join "`n" | & "$bin\llvm-ar.exe" -M
    if ($LASTEXITCODE) { throw 'llvm-ar could not combine the archives' }
} finally { Pop-Location }

New-Item -ItemType Directory -Force $Out | Out-Null
# Without its debug information it is 20 MB, not 330
& "$bin\llvm-strip.exe" -g -o "$Out\libshaderc_combined.a" "$obj\libshaderc_combined.a"
Copy-Item -Recurse -Force "$src\libshaderc\include" $Out
Write-Host "Done: $Out"
