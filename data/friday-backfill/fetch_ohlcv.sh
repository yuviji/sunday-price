#!/bin/bash
# GeckoTerminal minute OHLCV, deepest pool per token. before_timestamp = 2026-12-04T21:06:00Z (1768...); limit 60 => covers ~20:07-21:05Z
declare -A P=( [NVDAx]=49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6 [SPYx]=6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE [CRCLx]=GYqHjuDzTiw7i52Xv1qohDE6eJr6eSZpsrBVikGZyaFV [TSLAx]=8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF [QQQx]=GMjGLWzvK75LPetrgAmdeXnvxc4fUuQPwJxeQqTDU1aG [AAPLx]=CKwJZwm7oj3nu4653N1EpDrqXbXAYXoPFiPeEnLouF8y )
B=$(date -u -d '2026-12-04 21:06:00' +%s)
for t in NVDAx SPYx CRCLx TSLAx QQQx AAPLx; do
  u="https://api.geckoterminal.com/api/v2/networks/solana/pools/${P[$t]}/ohlcv/minute?aggregate=1&before_timestamp=$B&limit=60&currency=usd&include_empty_intervals=true"
  echo "$u" > raw/${t}__gt-ohlcv-minute.url
  curl -s -w "\n%{http_code}\n" -H 'accept: application/json;version=20230302' "$u" > raw/${t}__gt-ohlcv-minute.json
  echo "$t $(tail -1 raw/${t}__gt-ohlcv-minute.json) $(head -c 150 raw/${t}__gt-ohlcv-minute.json)"; sleep 4
done
