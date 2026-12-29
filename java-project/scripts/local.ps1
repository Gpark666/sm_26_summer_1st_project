param(
    [ValidateSet('Start', 'Stop', 'Check')][string]$Action = 'Check',
    [switch]$Lan
)

$ErrorActionPreference = 'Stop'
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$backendDir = Join-Path $projectRoot 'backend'
$webDir = Join-Path $projectRoot 'web'
$jarPath = Join-Path $backendDir 'build\libs\open-toilet-backend-0.0.1-SNAPSHOT.jar'
$sha = [Security.Cryptography.SHA256]::Create()
try { $rootHash = ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($projectRoot.ToLowerInvariant()))).Replace('-', '')).Substring(0, 12) }
finally { $sha.Dispose() }
$stateDir = Join-Path $env:TEMP "OpenToiletFinder-$rootHash"
New-Item -ItemType Directory -Force -Path $stateDir | Out-Null

function Test-TcpPort([int]$Port) {
    $client = [Net.Sockets.TcpClient]::new()
    try {
        $pending = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
        if (-not $pending.AsyncWaitHandle.WaitOne(700)) { return $false }
        $client.EndConnect($pending)
        return $client.Connected
    } catch { return $false } finally { $client.Dispose() }
}

function Get-JavaVersionText {
    $previousPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        return ((& java -version 2>&1 | ForEach-Object { "$_" }) -join ' ')
    } finally { $ErrorActionPreference = $previousPreference }
}

function Get-TrackedProcess([string]$Name) {
    $pidFile = Join-Path $stateDir "$Name.pid"
    if (-not (Test-Path -LiteralPath $pidFile)) { return $null }
    $savedPid = 0
    if (-not [int]::TryParse((Get-Content -LiteralPath $pidFile -Raw).Trim(), [ref]$savedPid)) { return $null }
    return Get-CimInstance Win32_Process -Filter "ProcessId=$savedPid" -ErrorAction SilentlyContinue
}

function Test-TrackedBackend($Process) {
    return $null -ne $Process -and $Process.CommandLine -and $Process.CommandLine.IndexOf($jarPath, [StringComparison]::OrdinalIgnoreCase) -ge 0
}

function Test-TrackedWeb($Process) {
    return $null -ne $Process -and $Process.CommandLine -and $Process.CommandLine.IndexOf($webDir, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and $Process.CommandLine.IndexOf('vite', [StringComparison]::OrdinalIgnoreCase) -ge 0
}

function Test-Http([string]$Uri) {
    try {
        $response = Invoke-WebRequest -Uri $Uri -UseBasicParsing -TimeoutSec 3
        return [pscustomobject]@{ Ok = ([int]$response.StatusCode -ge 200 -and [int]$response.StatusCode -lt 400); Status = [int]$response.StatusCode; Content = $response.Content }
    } catch {
        $status = 0
        if ($_.Exception.Response) { try { $status = [int]$_.Exception.Response.StatusCode } catch {} }
        return [pscustomobject]@{ Ok = $false; Status = $status; Content = '' }
    }
}

function Assert-LocalDatabaseConfiguration {
    $candidate = 'jdbc:mysql://127.0.0.1:3306/open_toilet_devtest'
    if ([string]::IsNullOrWhiteSpace($env:DB_USERNAME) -or $env:DB_USERNAME -ieq 'root') {
        throw 'Set DB_USERNAME to an existing non-root development database account. No server was started.'
    }
    if ([string]::IsNullOrWhiteSpace($env:DB_PASSWORD)) {
        throw 'DB_PASSWORD is not present in this process. No server was started.'
    }
    if (-not (Test-TcpPort 3306)) { throw 'MySQL 127.0.0.1:3306 is not reachable. Start MySQL and retry.' }
    # Override any inherited URL only in this local helper process.
    $env:DB_URL = $candidate
    $env:VITE_API_BASE_URL = 'http://localhost:8080/api/v1'
    $env:VITE_DEMO_MODE = 'false'
    return ($candidate -replace '^jdbc:mysql://(?:localhost|127\.0\.0\.1):3306/([^?]+).*$', '$1')
}

function Show-HealthAndWeb {
    $health = Test-Http 'http://localhost:8080/api/v1/health'
    if ($health.Ok) {
        try {
            $data = ($health.Content | ConvertFrom-Json).data
            Write-Host "[OK] Backend health HTTP $($health.Status); status=$($data.status); database=$($data.database)"
        } catch { Write-Host "[OK] Backend health HTTP $($health.Status)" }
        $searchUri = 'http://localhost:8080/api/v1/toilets/search?keyword=%EC%95%84%EC%82%B0'
        $search = Test-Http $searchUri
        if ($search.Ok) {
            try {
                $payload = $search.Content | ConvertFrom-Json
                $rows = @($payload.data)
                $withCoords = @($rows | Where-Object { $null -ne $_.latitude -and $null -ne $_.longitude }).Count
                Write-Host "[OK] Read-only toilet search HTTP $($search.Status); rows=$($rows.Count); coordinateRows=$withCoords"
            } catch { Write-Host "[WARN] Search returned HTTP $($search.Status), but the response was not the expected API envelope." }
        } else { Write-Host '[WARN] Read-only toilet search API did not respond successfully.' }
    } else { Write-Host '[FAIL] Backend health endpoint did not respond successfully.' }

    foreach ($path in @('/', '/report')) {
        $page = Test-Http "http://127.0.0.1:5173$path"
        if ($page.Ok) { Write-Host "[OK] Web $path HTTP $($page.Status)" } else { Write-Host "[FAIL] Web $path is unreachable." }
    }
}

if ($Action -eq 'Check') {
    $java = Get-Command java -ErrorAction SilentlyContinue
    $node = Get-Command node -ErrorAction SilentlyContinue
    $npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
    if ($java) { Write-Host (Get-JavaVersionText) } else { Write-Host '[FAIL] Java not found.' }
    if ($node) { node -v } else { Write-Host '[FAIL] Node.js not found.' }
    if ($npm) { npm.cmd -v } else { Write-Host '[FAIL] npm not found.' }
    Write-Host "[INFO] DB_URL database name: $(if ($env:DB_URL -match '/([^/?]+)(\?|$)') { $Matches[1] } else { 'not set' })"
    Write-Host "[INFO] MySQL 3306: $(Test-TcpPort 3306)"
    Write-Host "[INFO] Backend 8080: $(Test-TcpPort 8080)"
    Write-Host "[INFO] Web 5173: $(Test-TcpPort 5173)"
    Show-HealthAndWeb
    exit 0
}

if ($Action -eq 'Stop') {
    foreach ($name in @('web', 'backend')) {
        $process = Get-TrackedProcess $name
        $owned = if ($name -eq 'web') { Test-TrackedWeb $process } else { Test-TrackedBackend $process }
        if ($owned) {
            if ($name -eq 'web') { & taskkill.exe /PID $process.ProcessId /T /F *> $null }
            else { Stop-Process -Id $process.ProcessId -Force -ErrorAction SilentlyContinue }
            Write-Host "[OK] Stopped this project's $name process."
        } else {
            Write-Host "[INFO] No tracked $name process for this project; left all other processes untouched."
        }
        Remove-Item -LiteralPath (Join-Path $stateDir "$name.pid") -Force -ErrorAction SilentlyContinue
    }
    exit 0
}

try {
    $databaseName = Assert-LocalDatabaseConfiguration
    Write-Host "[OK] Local database target validated: $databaseName (credentials are not displayed)."
    $java = Get-Command java -ErrorAction Stop
    $node = Get-Command node -ErrorAction Stop
    $npm = Get-Command npm.cmd -ErrorAction Stop
    $javaVersion = Get-JavaVersionText
    if ($javaVersion -notmatch '"21(?:[.\"]|$)') { throw 'Java 21 is required. No server was started.' }
    node -v | Out-Host
    npm.cmd -v | Out-Host

    if (-not (Test-Path -LiteralPath $jarPath)) {
        Push-Location $backendDir
        try {
            & .\gradlew.bat bootJar --no-daemon --max-workers=1 "-Dorg.gradle.jvmargs=-Xms128m -Xmx512m -XX:MaxMetaspaceSize=256m"
            if ($LASTEXITCODE -ne 0) { throw 'Backend bootJar build failed; inspect Gradle output above.' }
        } finally { Pop-Location }
    }

    if (Test-TcpPort 8080) {
        $process = Get-TrackedProcess 'backend'
        if (-not (Test-TrackedBackend $process)) { throw 'Port 8080 is already occupied by a process not started by this project helper. It was left untouched.' }
        Write-Host '[INFO] This project backend is already running.'
    } else {
        $bindArg = if ($Lan) { '--server.address=0.0.0.0' } else { '--server.address=127.0.0.1' }
        $stdout = Join-Path $stateDir 'backend.stdout.log'
        $stderr = Join-Path $stateDir 'backend.stderr.log'
        $backend = Start-Process -FilePath $java.Source -WorkingDirectory $projectRoot -PassThru -WindowStyle Hidden `
            -ArgumentList @('-Xms128m', '-Xmx512m', '-jar', ('"{0}"' -f $jarPath), '--spring.profiles.active=local', $bindArg) `
            -RedirectStandardOutput $stdout -RedirectStandardError $stderr
        Set-Content -LiteralPath (Join-Path $stateDir 'backend.pid') -Value $backend.Id -NoNewline
        Write-Host '[INFO] Started Spring Boot with the local profile; seeder and scheduled sync remain disabled.'
    }

    $backendReady = $false
    for ($attempt = 0; $attempt -lt 45; $attempt++) {
        $health = Test-Http 'http://localhost:8080/api/v1/health'
        if ($health.Ok) {
            try {
                $body = $health.Content | ConvertFrom-Json
                if ($body.success -and $body.data.status -eq 'UP' -and $body.data.database -eq 'UP') { $backendReady = $true; break }
            } catch {}
        }
        Start-Sleep -Seconds 1
    }
    if (-not $backendReady) {
        $logPath = Join-Path $stateDir 'backend.stderr.log'
        throw "Backend health or DB check failed. Inspect the local log at $logPath."
    }
    Write-Host '[OK] Backend health and database are UP.'

    if (Test-TcpPort 5173) {
        $process = Get-TrackedProcess 'web'
        if (-not (Test-TrackedWeb $process)) { throw 'Port 5173 is already occupied by a process not started by this project helper. It was left untouched.' }
        Write-Host '[INFO] This project Vite server is already running.'
    } else {
        $cmd = Get-Command $env:ComSpec -ErrorAction Stop
        $webCommand = '/d /s /c "cd /d "' + $webDir + '" && npm run dev -- --host 127.0.0.1 --port 5173 --strictPort"'
        $webProcess = Start-Process -FilePath $cmd.Source -WorkingDirectory $webDir -ArgumentList $webCommand -PassThru -WindowStyle Hidden `
            -RedirectStandardOutput (Join-Path $stateDir 'web.stdout.log') -RedirectStandardError (Join-Path $stateDir 'web.stderr.log')
        Set-Content -LiteralPath (Join-Path $stateDir 'web.pid') -Value $webProcess.Id -NoNewline
        Write-Host '[INFO] Started Vite on 127.0.0.1:5173 with the local API and demo settings.'
    }

    $webReady = $false
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        $page = Test-Http 'http://127.0.0.1:5173/'
        if ($page.Ok) { $webReady = $true; break }
        Start-Sleep -Seconds 1
    }
    if (-not $webReady) { throw "Vite did not become ready. Inspect $(Join-Path $stateDir 'web.stderr.log')." }
    Show-HealthAndWeb
    Write-Host "[INFO] Logs and project-owned process IDs are stored outside the repository: $stateDir"
} catch {
    Write-Host "[FAIL] $($_.Exception.Message)"
    exit 1
}
