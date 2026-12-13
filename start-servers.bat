@echo off
title Distributed File Storage - Start Servers

set "PROJECT=%~dp0"
set "JAVA=C:\Program Files\Apache NetBeans\jdk\bin\java.exe"
set "CLASSES=%PROJECT%target\classes"

if not exist "%JAVA%" (
    echo Java not found.
    pause
    exit /b 1
)

if not exist "%CLASSES%\com\dfs\server\CoordinatorHttpApi.class" (
    echo Project is not built or CoordinatorHttpApi is missing.
    echo Run Clean and Build in NetBeans first.
    pause
    exit /b 1
)

echo Starting storage nodes...

start "Node 1" cmd /k ""%JAVA%" -cp "%CLASSES%" com.dfs.storage.Node1Server"
timeout /t 2 /nobreak >nul

start "Node 2" cmd /k ""%JAVA%" -cp "%CLASSES%" com.dfs.storage.Node2Server"
timeout /t 2 /nobreak >nul

start "Node 3" cmd /k ""%JAVA%" -cp "%CLASSES%" com.dfs.storage.Node3Server"
timeout /t 2 /nobreak >nul

start "Node 4 - BACKUP" cmd /k ""%JAVA%" -cp "%CLASSES%" com.dfs.storage.Node4Server"
timeout /t 2 /nobreak >nul

start "Coordinator (TCP 6000 / HTTP 6080)" cmd /k ""%JAVA%" -cp "%CLASSES%" com.dfs.server.CoordinatorServer"

echo.
echo All five server processes launched (Coordinator TCP: 6000, HTTP API: 6080).
pause