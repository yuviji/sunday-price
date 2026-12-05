#!/bin/bash
# Fetch top pools per mint from GeckoTerminal (raw saved)
declare -A M=( [NVDAx]=Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh [SPYx]=XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W [CRCLx]=XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1 [TSLAx]=XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB [QQQx]=Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ [AAPLx]=XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp )
for t in "${!M[@]}"; do
  u="https://api.geckoterminal.com/api/v2/networks/solana/tokens/${M[$t]}/pools?page=1"
  curl -s -w "\n%{http_code}\n" -H 'accept: application/json;version=20230302' "$u" > raw/${t}__gt-pools.json
  echo "$t $(tail -1 raw/${t}__gt-pools.json)"; sleep 3
done
