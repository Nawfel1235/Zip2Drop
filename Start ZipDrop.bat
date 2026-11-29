@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"

title ZipDrop P2P

echo.
echo   ============================================
echo        ZIPDROP P2P - ONE-CLICK SETUP
echo   ============================================
echo.

REM =========================================================
REM CONFIGURATION
REM =========================================================

set "PORT=3000"
set "NODE_EXE="
set "CLOUDFLARED_EXE=%CD%\.runtime\cloudflared.exe"
REM Optional stable tunnel (requires: cloudflared tunnel login + a created tunnel).
REM Example: set CLOUDFLARE_TUNNEL_NAME=zipdrop
set "CLOUDFLARE_TUNNEL_NAME="

REM =========================================================
REM CHECK SERVER FILE
REM =========================================================

if not exist "server.js" (
    echo.
    echo   [ERROR] server.js introuvable.
    echo.
    echo   Ce fichier doit se trouver dans :
    echo   %CD%
    echo.
    pause
    exit /b 1
)

REM =========================================================
REM STEP 1 - FIND NODE.JS
REM =========================================================

echo   [1/3] Recherche de Node.js...
echo.

where node >nul 2>&1

if not errorlevel 1 (
    set "NODE_EXE=node"
    echo   Node.js trouve dans le PATH.
    goto :node_ok
)

if exist ".runtime\node\node.exe" (
    set "NODE_EXE=%CD%\.runtime\node\node.exe"
    echo   Node.js portable trouve.
    goto :node_ok
)

echo   Node.js n'est pas installe.
echo   Telechargement d'une version portable...
echo.

if not exist ".runtime" mkdir ".runtime"

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
"[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; ^
Invoke-WebRequest -Uri 'https://nodejs.org/dist/v22.14.0/node-v22.14.0-win-x64.zip' ^
-OutFile '.runtime\node.zip'"

if errorlevel 1 (
    echo.
    echo   [ERROR] Impossible de telecharger Node.js.
    echo.
    echo   Installe Node.js manuellement depuis :
    echo   https://nodejs.org
    echo.
    pause
    exit /b 1
)

echo   Extraction de Node.js...

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
"Expand-Archive -Path '.runtime\node.zip' -DestinationPath '.runtime' -Force"

if errorlevel 1 (
    echo.
    echo   [ERROR] Impossible d'extraire Node.js.
    pause
    exit /b 1
)

if exist ".runtime\node" rmdir /s /q ".runtime\node"

move ".runtime\node-v22.14.0-win-x64" ".runtime\node" >nul 2>&1

if not exist ".runtime\node\node.exe" (
    echo.
    echo   [ERROR] node.exe introuvable apres extraction.
    echo.
    pause
    exit /b 1
)

del ".runtime\node.zip" >nul 2>&1

set "NODE_EXE=%CD%\.runtime\node\node.exe"

:node_ok

echo   Node.js : OK
echo.

REM =========================================================
REM STEP 2 - CHOOSE MODE
REM =========================================================

echo   ============================================
echo        COMMENT VEUX-TU PARTAGER ?
echo   ============================================
echo.
echo     [1] Juste moi / test sur ce PC
echo         localhost
echo.
echo     [2] Un ami sur le MEME Wi-Fi
echo         LAN
echo.
echo     [3] Un ami N'IMPORTE OU
echo         Cloudflare Tunnel
echo.

set "MODE="
set /p "MODE=  Choisis 1, 2 ou 3 [1] : "

REM Default to local-only mode; public sharing must be selected explicitly.
if not defined MODE set "MODE=1"

echo.

if "%MODE%"=="1" goto :mode_local
if "%MODE%"=="2" goto :mode_lan
if "%MODE%"=="3" goto :mode_cloudflare

echo   [ERROR] Choix invalide : %MODE%
echo.
echo   Choisis uniquement 1, 2 ou 3.
echo.
pause
exit /b 1


REM =========================================================
REM MODE 1 - LOCALHOST
REM =========================================================

:mode_local
set "HOST=127.0.0.1"

echo   ============================================
echo        MODE LOCALHOST
echo   ============================================
echo.
echo   URL :
echo   http://localhost:%PORT%
echo.
echo   Demarrage du serveur...
echo.

"%NODE_EXE%" server.js

echo.
echo   Le serveur s'est arrete.
echo.
pause
exit /b


REM =========================================================
REM MODE 2 - LAN
REM =========================================================

:mode_lan
set "HOST=0.0.0.0"

echo   ============================================
echo        MODE LAN
echo   ============================================
echo.
echo   Demarrage du serveur...
echo.
echo   Ton ami devra utiliser :
echo.
echo   http://TON-IP-LOCALE:%PORT%
echo.
echo   Pour connaitre ton IP, utilise :
echo   ipconfig
echo.
echo   ============================================
echo.

"%NODE_EXE%" server.js

echo.
echo   Le serveur s'est arrete.
echo.
pause
exit /b


REM =========================================================
REM MODE 3 - CLOUDFLARE
REM =========================================================

:mode_cloudflare
set "HOST=127.0.0.1"

echo   ============================================
echo        MODE INTERNET
echo        CLOUDFLARE TUNNEL
echo   ============================================
echo.

REM ---------------------------------------------------------
REM Download cloudflared
REM ---------------------------------------------------------

if exist "%CLOUDFLARED_EXE%" goto :cloudflared_ready

echo   Cloudflared n'est pas encore installe.
echo.
echo   Telechargement de Cloudflare Tunnel...
echo   Environ 20 MB.
echo.

if not exist ".runtime" mkdir ".runtime"

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
"[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; ^
Invoke-WebRequest -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' ^
-OutFile '.runtime\cloudflared.exe'"

if errorlevel 1 (
    echo.
    echo   ============================================
    echo   [ERROR] TELECHARGEMENT CLOUDFLARED ECHOUE
    echo   ============================================
    echo.
    echo   Le fichier n'a pas pu etre telecharge.
    echo.
    echo   Verifie ta connexion Internet puis relance.
    echo.
    pause
    exit /b 1
)

if not exist "%CLOUDFLARED_EXE%" (
    echo.
    echo   [ERROR] cloudflared.exe n'a pas ete cree.
    echo.
    pause
    exit /b 1
)

:cloudflared_ready

echo   Cloudflared : OK
echo.

REM ---------------------------------------------------------
REM Check cloudflared
REM ---------------------------------------------------------

echo   Verification de Cloudflare Tunnel...
echo.

"%CLOUDFLARED_EXE%" --version

if errorlevel 1 (
    echo.
    echo   [ERROR] cloudflared.exe ne fonctionne pas.
    echo.
    pause
    exit /b 1
)

echo.

REM ---------------------------------------------------------
REM Start Node server
REM ---------------------------------------------------------

echo   Demarrage du serveur ZipDrop sur le port %PORT%...
echo.

REM Run the local server in the background without opening another console.
start "" /b "%NODE_EXE%" server.js

if errorlevel 1 (
    echo.
    echo   [ERROR] Impossible de lancer server.js.
    echo.
    pause
    exit /b 1
)

echo   Serveur lance.
echo.
echo   Attente du demarrage du serveur...
echo.

timeout /t 3 /nobreak >nul

REM ---------------------------------------------------------
REM Test localhost
REM ---------------------------------------------------------

echo   Test de http://localhost:%PORT% ...
echo.

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
"try { ^
    $r=Invoke-WebRequest -Uri 'http://localhost:%PORT%' -UseBasicParsing -TimeoutSec 5; ^
    Write-Host ('  Serveur HTTP OK - code ' + $r.StatusCode) ^
} catch { ^
    Write-Host '  ATTENTION : le serveur ne repond pas encore.' ^
}"

echo.

REM ---------------------------------------------------------
REM Start Cloudflare Tunnel
REM ---------------------------------------------------------

echo   ============================================
echo        TUNNEL CLOUDFLARE
echo   ============================================
echo.
if defined CLOUDFLARE_TUNNEL_NAME (
    echo   Tunnel nomme : %CLOUDFLARE_TUNNEL_NAME%
    echo   Son domaine Cloudflare restera stable entre les redemarrages.
) else (
    echo   Le lien public va apparaitre ci-dessous.
    echo   Le mode rapide utilise une URL temporaire Cloudflare.
)
echo.
echo   Il ressemblera a :
echo.
echo   https://ton-domaine.example.com  (tunnel nomme)
echo   https://xxxx-xxxx.trycloudflare.com  (mode rapide)
echo.
echo   GARDE CETTE FENETRE OUVERTE.
echo.
echo   ============================================
echo.
echo.

if defined CLOUDFLARE_TUNNEL_NAME (
    "%CLOUDFLARED_EXE%" tunnel run "%CLOUDFLARE_TUNNEL_NAME%"
) else (
    "%CLOUDFLARED_EXE%" tunnel --url "http://127.0.0.1:%PORT%" --no-autoupdate
)

REM ---------------------------------------------------------
REM Cloudflared stopped
REM ---------------------------------------------------------

echo.
echo.
echo   ============================================
echo        CLOUDFLARE S'EST ARRETE
echo   ============================================
echo.
echo   Si tu vois une erreur ci-dessus, envoie-moi
echo   le texte exact et je pourrai identifier le probleme.
echo.
pause
exit /b
