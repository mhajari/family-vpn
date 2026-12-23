# Installs, updates or removes the family VPN server. People open Install.cmd or Uninstall.cmd, which run this file.
# -Quiet asks nothing and is for automatic tests; it needs -Address. The other parameters are passed on by the script itself.
param(
    [switch]$Uninstall,
    [switch]$Quiet,
    [string]$Address,
    [string]$Site,
    [string]$Target = "$env:LOCALAPPDATA\FamilyVPN",
    [string]$Desktop = [Environment]::GetFolderPath('Desktop'),
    [string]$User = [Security.Principal.WindowsIdentity]::GetCurrent().Name
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$source   = Split-Path $PSScriptRoot
$taskName = 'Family VPN'
$ruleName = 'Family VPN server'
$panelUrl = 'http://127.0.0.1:8088'
$data     = Join-Path $Target 'data'
$settings = Join-Path $data 'settings.json'
$node     = Join-Path $Target 'node\node.exe'
$xray     = Join-Path $Target 'bin\xray.exe'
$shortcut = Join-Path $Desktop 'Family VPN.url'
$sites    = 'www.microsoft.com', 'www.samsung.com', 'www.nvidia.com', 'github.com'

$nodeVersion = 'v24.24.0'
$nodeSha     = '97CDE0E6F2BFC44422CDB37EA507CA06F257B8BD70852EE532D44684E46561FC'
$xrayVersion = 'v26.12.22'
$xraySha     = '911102B2E68F91E38C44A54081657C25C586A1F4119A809B68E24C2E382A369D'

# Windows asks for permission here, and the rest runs in the new window.
$me = New-Object Security.Principal.WindowsPrincipal ([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    $arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Target `"$Target`" -Desktop `"$Desktop`" -User `"$User`""
    if ($Uninstall) { $arguments += ' -Uninstall' }
    try { Start-Process powershell -Verb RunAs -ArgumentList $arguments } catch {
        Write-Host 'Windows permission was not given, so nothing was changed.' -ForegroundColor Red
        Read-Host 'Press Enter to close' | Out-Null
    }
    exit
}

function Get-Checked($url, $sha, $folder, $inner) {
    $zip = Join-Path $env:TEMP ([IO.Path]::GetRandomFileName() + '.zip')
    $new = "$folder.new"
    try {
        Invoke-WebRequest $url -OutFile $zip -UseBasicParsing
        if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $sha) { throw "The file from $url does not match its checksum, so it was not used." }
        if (Test-Path $new) { Remove-Item $new -Recurse -Force }
        Expand-Archive $zip $new -Force
        if (Test-Path $folder) { Remove-Item $folder -Recurse -Force }
        if ($inner) { Move-Item (Join-Path $new $inner) $folder; Remove-Item $new -Recurse -Force } else { Move-Item $new $folder }
    } finally {
        if (Test-Path $zip) { Remove-Item $zip -Force }
    }
}

function Stop-Server {
    if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) { Stop-ScheduledTask -TaskName $taskName }
    # Only the programs in our own folder, never another Node.js or Xray.
    Get-Process node, xray -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $node -or $_.Path -eq $xray } | Stop-Process -Force
    Start-Sleep 1
}

function Start-Server($logon) {
    $action = New-ScheduledTaskAction -Execute $node -Argument "`"$(Join-Path $Target 'server.js')`"" -WorkingDirectory $Target
    $options = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) `
        -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable
    # S4U runs without a window and without anyone signed in. No password is stored.
    $trigger = if ($logon -eq 'S4U') { New-ScheduledTaskTrigger -AtStartup } else { New-ScheduledTaskTrigger -AtLogOn -User $User }
    $principal = New-ScheduledTaskPrincipal -UserId $User -LogonType $logon -RunLevel Limited
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $options -Principal $principal -Force | Out-Null
    Start-ScheduledTask -TaskName $taskName
    foreach ($i in 1..20) {
        Start-Sleep 1
        try { Invoke-WebRequest $panelUrl -UseBasicParsing -TimeoutSec 3 | Out-Null; return $true } catch { }
    }
    return $false
}

function Remove-Rule { Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue | Remove-NetFirewallRule }

function Remove-Everything {
    Stop-Server
    if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $taskName -Confirm:$false }
    Remove-Rule
    if (Test-Path $shortcut) { Remove-Item $shortcut }
    foreach ($part in 'bin', 'node', 'server.js', 'names.js', 'presets.js', 'panel.html') {
        $path = Join-Path $Target $part
        if (Test-Path $path) { Remove-Item $path -Recurse -Force }
    }
    Write-Host 'The VPN server was removed.' -ForegroundColor Green
    if (Test-Path $data) {
        Write-Host "People, links and keys are still in $data"
        Write-Host 'Keep that folder if you may install again. Delete it yourself if not.'
    }
    Write-Host 'Remove the port forwarding in your router too. Sleep settings were not changed back; see Windows power settings.'
}

function Install-Everything {
    foreach ($file in 'server.js', 'names.js', 'presets.js', 'panel.html') {
        if (-not (Test-Path (Join-Path $source "server\$file"))) { throw 'Some files are missing. Extract the whole ZIP file and try again.' }
    }

    Write-Host '1/6 Checking this computer and your network...'
    $route = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Where-Object NextHop -ne '0.0.0.0' |
        Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | Select-Object -First 1
    if (-not $route) { throw 'This computer is not connected to a network with a router. If another VPN is on, turn it off.' }
    $net = Get-NetConnectionProfile -InterfaceIndex $route.InterfaceIndex
    $localIp = (Get-NetIPAddress -InterfaceIndex $route.InterfaceIndex -AddressFamily IPv4 | Select-Object -First 1).IPAddress
    Test-Connection $route.NextHop -Count 1 -Quiet | Out-Null # makes Windows look up the router's hardware address
    $router = Get-NetNeighbor -IPAddress $route.NextHop -InterfaceIndex $route.InterfaceIndex -ErrorAction SilentlyContinue | Select-Object -First 1
    $mac = "$($router.LinkLayerAddress)".ToLower()
    if ($mac -notmatch '^([0-9a-f]{2}-){5}[0-9a-f]{2}$' -or $mac -eq '00-00-00-00-00-00') { throw 'Could not read the hardware address of your router.' }
    if (-not $Quiet) {
        $answer = Read-Host "You are on the network '$($net.Name)'. Is this your home network? The VPN will run only here. (y/n)"
        if ($answer -notmatch '^y') { throw 'Connect to your home network and open Install.cmd again. Nothing was changed.' }
    }

    Stop-Server
    foreach ($port in 443, 8088, 8089, 10085) {
        $busy = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($busy) {
            $name = (Get-Process -Id $busy.OwningProcess -ErrorAction SilentlyContinue).ProcessName
            throw "Another program ($name) already uses port $port. Close it and try again."
        }
    }

    Write-Host '2/6 Downloading Node.js and Xray from their official pages...'
    New-Item -ItemType Directory -Force $data | Out-Null
    Get-Checked "https://nodejs.org/dist/$nodeVersion/node-$nodeVersion-win-x64.zip" $nodeSha (Join-Path $Target 'node') "node-$nodeVersion-win-x64"
    Get-Checked "https://github.com/XTLS/Xray-core/releases/download/$xrayVersion/Xray-windows-64.zip" $xraySha (Join-Path $Target 'bin') ''
    foreach ($file in 'server.js', 'names.js', 'presets.js', 'panel.html') { Copy-Item (Join-Path $source "server\$file") $Target -Force }

    Write-Host '3/6 Settings...'
    $validName = '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]*[a-z0-9]$'
    if (Test-Path $settings) {
        $old = Get-Content $settings -Raw | ConvertFrom-Json
        $homeAddress = $old.address
        $look = $old.sni
        Write-Host 'Keeping your people, links and settings.'
    } else {
        $homeAddress = $Address
        if (-not $homeAddress -and -not $Quiet) {
            Write-Host 'If your router has a DDNS name, such as myhome.example.com, type it. If not, just press Enter: your address today'
            Write-Host 'is used, and you can change it later in the panel.'
            $homeAddress = Read-Host 'DDNS name'
        }
        if (-not "$homeAddress".Trim()) { $homeAddress = (Invoke-WebRequest 'https://api.ipify.org' -UseBasicParsing).Content }
        $homeAddress = "$homeAddress".Trim().ToLower()
        if ($homeAddress -notmatch $validName) { throw "'$homeAddress' is not a valid address." }

        # From outside, the VPN looks like a visit to a normal website.
        $choices = if ($Site) { @($Site) } else { $sites }
        $look = $null
        foreach ($choice in $choices) {
            & $node (Join-Path $PSScriptRoot 'check-site.js') $choice
            if ($LASTEXITCODE -eq 0) { $look = $choice; break }
        }
        if (-not $look) { throw 'No suitable website could be reached. Check your internet connection and try again.' }
    }
    $json = [ordered]@{ address = $homeAddress; sni = $look; homeGateway = $route.NextHop; homeMac = $mac } | ConvertTo-Json
    [IO.File]::WriteAllText($settings, $json) # without a byte order mark, which Node.js can't read

    Write-Host '4/6 Opening port 443 in the Windows firewall, on private networks only...'
    if ($net.NetworkCategory -eq 'Public') { $net | Set-NetConnectionProfile -NetworkCategory Private }
    Remove-Rule
    New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Program $xray -Protocol TCP -LocalPort 443 -Action Allow -Profile Private | Out-Null

    Write-Host '5/6 Keeping this computer awake while it is plugged in, also with the lid closed...'
    powercfg /change standby-timeout-ac 0
    powercfg /change hibernate-timeout-ac 0
    powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
    powercfg /setactive SCHEME_CURRENT

    Write-Host '6/6 Starting the server, now and every time Windows starts...'
    $started = $false
    try { $started = Start-Server 'S4U' } catch { Write-Host 'Starting it with Windows did not work, so it will start when you sign in.' }
    if (-not $started) { Stop-Server; $started = Start-Server 'Interactive' }
    if (-not $started) { throw 'The server did not start. Restart the computer and open Install.cmd again.' }
    [IO.File]::WriteAllText($shortcut, "[InternetShortcut]`r`nURL=$panelUrl`r`n")

    Write-Host ''
    Write-Host 'The server is ready.' -ForegroundColor Green
    Write-Host ''
    Write-Host 'ONE THING LEFT, in your router, because no program can safely do it for you:' -ForegroundColor Yellow
    Write-Host "  1. Open http://$($route.NextHop) and sign in."
    Write-Host "  2. Reserve the address $localIp for this computer (often called DHCP reservation)."
    Write-Host "  3. Forward port 443, TCP, to $localIp port 443 (port forwarding)."
    Write-Host 'If it still does not work from outside, ask your internet provider for a public IPv4 address.'
    Write-Host ''
    Write-Host "Then open 'Family VPN' on your desktop, choose a password, and add people."
    if (-not $Quiet) { Start-Process explorer.exe $panelUrl }
}

$code = 0
try {
    if ($Uninstall) { Remove-Everything } else { Install-Everything }
} catch {
    $code = 1
    Write-Host ''
    Write-Host "STOPPED: $($_.Exception.Message)" -ForegroundColor Red
}
if (-not $Quiet) { Read-Host 'Press Enter to close' | Out-Null }
exit $code
