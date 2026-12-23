# Signs the app with your own key. Put the files from the GitHub build in android/build-output first.
# The key is made on the first run. Keep android/signing private and backed up: updates must use the same key.
param([string]$JavaHome = $env:JAVA_HOME)
$ErrorActionPreference = 'Stop'
if (-not $JavaHome) { $JavaHome = "$env:ProgramFiles\Android\Android Studio\jbr" }
$java = Join-Path $JavaHome 'bin\java.exe'
$keytool = Join-Path $JavaHome 'bin\keytool.exe'
if (-not (Test-Path $java)) { throw 'Java was not found. Install Android Studio, or pass -JavaHome with the folder of a JDK.' }

$in = Join-Path $PSScriptRoot 'build-output'
$signing = Join-Path $PSScriptRoot 'signing'
$key = Join-Path $signing 'app-signing.jks'
$pass = Join-Path $signing 'app-signing.pass'
$out = Join-Path $PSScriptRoot 'family-vpn.apk'
New-Item -ItemType Directory -Force $signing | Out-Null

if (-not (Test-Path $key)) {
    $bytes = New-Object byte[] 24
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    [IO.File]::WriteAllText($pass, [BitConverter]::ToString($bytes).Replace('-', ''))
    & $keytool -genkeypair -keystore $key -storepass:file $pass -alias app -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=Family VPN'
    if ($LASTEXITCODE) { throw 'Could not make the signing key.' }
}
& $java -jar "$in\apksigner.jar" sign --v4-signing-enabled false --ks $key --ks-pass "file:$pass" --out $out "$in\family-vpn-unsigned.apk"
if ($LASTEXITCODE) { throw 'Signing failed.' }
& $java -jar "$in\apksigner.jar" verify $out
if ($LASTEXITCODE) { throw 'The signed file did not verify.' }
"Made $out"
