#!/bin/bash
# Second-deepest pool (token/USDC where possible) minute candles, no empty-interval fill, same window as primary.
declare -A P=( [NVDAx]=6R4r93V5fcMzc13CL2enEepDSYcr4Qx3ptZBDwudTXCo [SPYx]=4pCZCVEiYyT4efNdXUdL2tJF8VGMgiMXrZWq6FiNXhRw [CRCLx]=Hv44BZaqT5URrrAtGk6jvfbWKL2PytWA4ur2r1QnvtQa [TSLAx]=HHQUnUbmWLrYzkscDY1C3deEFbGtiGBGoHjpANogmvum [QQQx]=FSLSua26xaXSLUG31SnyifgS6wgkRh5SirbCZW9zXNoG [AAPLx]=ApniVWuZbZoruTAJdyJcLBA4AVw4DKGdV5fHxo6qrAZT )
for t in NVDAx SPYx CRCLx TSLAx QQQx AAPLx; do
  u="https://api.geckoterminal.com/api/v2/networks/solana/pools/${P[$t]}/ohlcv/minute?aggregate=1&before_timestamp=1796418360&limit=60&currency=usd"
  echo "$u" > raw/${t}__gt-ohlcv-minute-pool2.url
  curl -s -w "%{http_code}" -o raw/${t}__gt-ohlcv-minute-pool2.json -H 'accept: application/json;version=20230302' "$u" > raw/${t}__gt-ohlcv-minute-pool2.http; echo " $t $(cat raw/${t}__gt-ohlcv-minute-pool2.http)"; sleep 4
done
