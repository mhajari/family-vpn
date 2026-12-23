# For GitHub's automatic test: checks that the installed server works. Not needed by people.
param([switch]$Again)
$ErrorActionPreference = 'Stop'
$panel = 'http://127.0.0.1:8088'
$headers = @{ 'X-Panel' = '1' }
$password = @{ password = 'only-for-this-test' } | ConvertTo-Json
$first = if ($Again) { 'login' } else { 'setPassword' }
Invoke-RestMethod "$panel/api/$first" -Method Post -Headers $headers -Body $password -SessionVariable session | Out-Null
if (-not $Again) { Invoke-RestMethod "$panel/api/addUser" -Method Post -Headers $headers -Body '{"name":"Test person"}' -WebSession $session | Out-Null }
foreach ($i in 1..15) {
    Start-Sleep 2
    $state = Invoke-RestMethod "$panel/api/state" -Headers $headers -WebSession $session
    if ($state.running) { break }
}
if (-not $state.running) { throw "Not running. At home: $($state.atHome). $($state.lastError)" }
if (@($state.users).Count -ne 1) { throw "Expected one person, found $(@($state.users).Count)" }
if ($state.host -ne 'vpn.example.com') { throw "Wrong address: $($state.host)" }
if (-not (Get-NetTCPConnection -LocalPort 443 -State Listen -ErrorAction SilentlyContinue)) { throw 'Nothing listens on port 443' }
$task = Get-ScheduledTask 'Family VPN'
"Works. Start type: $($task.Principal.LogonType), person kept: $($Again.IsPresent)"
