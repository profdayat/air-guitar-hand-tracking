#!/bin/sh
# Jalankan server lokal, lalu buka http://localhost:8765 di Chrome.
cd "$(dirname "$0")" && exec python3 -m http.server "${1:-8765}" --bind 127.0.0.1
