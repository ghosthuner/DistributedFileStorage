@echo off
title Distributed File Storage - Stop Servers

echo Stopping Distributed File Storage servers...

powershell -NoProfile -Command "$classes = @('com.dfs.storage.Node1Server','com.dfs.storage.Node2Server','com.dfs.storage.Node3Server','com.dfs.storage.Node4Server','com.dfs.server.CoordinatorServer'); Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'java.exe' -and $_.CommandLine -and ($cmd = $_.CommandLine) -and ($classes | Where-Object { $cmd.Contains($_) }) } | ForEach-Object { Write-Host ('Stopping PID ' + $_.ProcessId); Stop-Process -Id $_.ProcessId -Force }"

echo.
echo Server shutdown command completed.
pause