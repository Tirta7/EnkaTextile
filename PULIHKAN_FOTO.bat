@echo off
title EnkaTextile - Pemulihan Foto Produk
color 0b
setlocal enabledelayedexpansion

echo ============================================================
echo      ENKATEXTILE - ALAT PEMULIHAN FOTO PRODUK OTOMATIS
echo ============================================================
echo.
echo PENTING: JANGAN jalankan 'docker system prune' atau bersihkan Docker!
echo.
echo [1/3] Memastikan folder uploads di container aktif...
docker exec vocpos-app mkdir -p /app/artifacts/api-server/uploads/products 2>nul
if errorlevel 1 (
    echo [ERROR] Container vocpos-app belum berjalan. Jalankan 'docker compose up -d' terlebih dahulu!
    pause
    exit /b 1
)

echo [2/3] Memindai layer Docker untuk mencari file foto produk yang terhapus...
echo       (Proses ini memindai penyimpanan Docker, mohon tunggu sebentar...)

docker run --rm -v /var/lib/docker:/rootfs alpine sh -c "find /rootfs -name 'product-*' 2>/dev/null | wc -l" > "%TEMP%\jumlah_foto.txt" 2>nul

set /p JUMLAH=<"%TEMP%\jumlah_foto.txt"
echo.
echo       Status: Ditemukan sekitar !JUMLAH! file foto produk di layer Docker!

if "!JUMLAH!"=="0" (
    echo.
    echo [INFO] Foto tidak ditemukan di cache layer Docker otomatis.
    echo        Jika Anda memiliki salinan foto kain di folder komputer / HP,
    echo        Anda dapat menyalinnya sekaligus tanpa upload satu per satu.
    echo.
) else (
    echo.
    echo [3/3] Memulihkan dan menyalin seluruh foto kembali ke EnkaTextile...
    docker run --rm -v /var/lib/docker:/rootfs --volumes-from vocpos-app alpine sh -c "mkdir -p /app/artifacts/api-server/uploads/products && find /rootfs -name 'product-*' -exec cp -n {} /app/artifacts/api-server/uploads/products/ \; 2>/dev/null"
    echo.
    echo [BERHASIL] Seluruh foto produk yang ditemukan telah disalin kembali!
    echo            Silakan refresh browser katalog enkatextile.co.id Anda.
)

echo.
echo ============================================================
echo                      PROSES SELESAI
echo ============================================================
pause
