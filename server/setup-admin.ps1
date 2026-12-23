# One-time setup for the family VPN server. Run as administrator, while connected to your home network.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$url  = 'https://github.com/XTLS/Xray-core/releases/download/v26.12.22/Xray-windows-64.zip'
$sha  = '911102B2E68F91E38C44A54081657C25C586A1F4119A809B68E24C2E382A369D'
$bin  = Join-Path $PSScriptRoot 'bin'
$data = Join-Path $PSScriptRoot 'data'
$zip  = Join-Path $env:TEMP 'xray-26.12.22.zip'
$settingsFile = Join-Path $data 'settings.json'

try {
    Write-Host '1/5 Finding your home network...'
    $route = Get-NetRoute -DestinationPrefix '0.0.0.0/0' | Where-Object NextHop -ne '0.0.0.0' |
        Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | Select-Object -First 1
    if (-not $route) { throw 'This computer is not connected to a network with a router.' }
    $net = Get-NetConnectionProfile -InterfaceIndex $route.InterfaceIndex
    Test-Connection $route.NextHop -Count 1 -Quiet | Out-Null # makes Windows look up the router's hardware address
    $router = Get-NetNeighbor -IPAddress $route.NextHop -InterfaceIndex $route.InterfaceIndex | Select-Object -First 1
    if ($router.LinkLayerAddress -notmatch '^([0-9A-F]{2}-){5}[0-9A-F]{2}$' -or $router.LinkLayerAddress -eq '00-00-00-00-00-00') {
        throw 'Could not read the hardware address of your router.'
    }
    if ((Read-Host "You are on '$($net.Name)'. Is this your home network? The VPN will run only here. Type yes") -ne 'yes') {
        throw 'Connect to your home network and run this again. Nothing was changed.'
    }

    if (Test-Path $settingsFile) {
        Write-Host '2/5 Keeping the settings you already have.'
    } else {
        Write-Host '2/5 Two questions...'
        $address = (Read-Host 'The DDNS name of your home, such as myhome.example.com').Trim().ToLower()
        Write-Host 'The VPN looks like a visit to a normal website. Pick a large foreign site that supports TLS 1.3 and is not blocked where your family lives.'
        $sni = (Read-Host 'That website, such as www.example.com').Trim().ToLower()
        foreach ($name in $address, $sni) {
            if ($name -notmatch '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$') { throw "'$name' is not a valid name." }
        }
        New-Item -ItemType Directory -Force $data | Out-Null
        $json = [ordered]@{ address = $address; sni = $sni; homeGateway = $route.NextHop; homeMac = $router.LinkLayerAddress.ToLower() } | ConvertTo-Json
        [IO.File]::WriteAllText($settingsFile, $json) # without a byte order mark, which Node.js can't read
    }

    Write-Host '3/5 Downloading Xray from its official GitHub page...'
    Invoke-WebRequest $url -OutFile $zip -UseBasicParsing
    if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $sha) {
        Remove-Item $zip
        throw 'The downloaded file does not match the official checksum. Xray was not installed.'
    }
    Expand-Archive $zip $bin -Force
    Remove-Item $zip

    Write-Host '4/5 Opening port 443 for Xray, on private networks only...'
    $net | Set-NetConnectionProfile -NetworkCategory Private
    Get-NetFirewallRule -DisplayName 'Family VPN (home only)' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    New-NetFirewallRule -DisplayName 'Family VPN (home only)' -Direction Inbound `
        -Program (Join-Path $bin 'xray.exe') -Protocol TCP -LocalPort 443 -Action Allow -Profile Private | Out-Null

    Write-Host '5/5 Keeping this computer awake while it is plugged in, also with the lid closed...'
    powercfg /change standby-timeout-ac 0
    powercfg /change hibernate-timeout-ac 0
    powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
    powercfg /setactive SCHEME_CURRENT

    Write-Host ''
    Write-Host 'ALL DONE. Now start the server: node server.js' -ForegroundColor Green
} catch {
    Write-Host ''
    Write-Host "STOPPED: $($_.Exception.Message)" -ForegroundColor Red
}
