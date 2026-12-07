#!/usr/bin/env python3
"""Apply the card rule to the raw GeckoTerminal no-fill minute candles.
Rule: last price stamp at or before 2026-12-04T21:00:00Z (1:00:00 PM PT), looking back at most 5 min (>= 20:55:00Z).
A GeckoTerminal candle is stamped by its open minute; only candles that exist in the no-fill response (i.e. had a trade)
count. A candle opened at 20:59:00Z closes by 20:59:59Z, so its close is at or before 21:00:00Z.
GeckoTerminal quotes USD per raw token; the UI-share price divides by the mint scaledUiAmount multiplier in force (from the late run file; every change date is before 2026-12-04T21:00Z).
Output: reference.json (the candle used, per token) and a printed table. Raw files are not modified."""
import json, datetime as dt, glob, sys
if not glob.glob('raw/*__gt-ohlcv-minute-nofill.json'):
    sys.exit("raw CoinGecko and GeckoTerminal responses are deleted within 24 hours of a fetch (CoinGecko's hackathon rule), so this cannot re-run; the committed reference.json is the record")
CUT=1796418000; LOOK=300
POOLS={'NVDAx':'49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6','SPYx':'6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE','CRCLx':'GYqHjuDzTiw7i52Xv1qohDE6eJr6eSZpsrBVikGZyaFV','TSLAx':'8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF','QQQx':'GMjGLWzvK75LPetrgAmdeXnvxc4fUuQPwJxeQqTDU1aG','AAPLx':'CKwJZwm7oj3nu4653N1EpDrqXbXAYXoPFiPeEnLouF8y'}
RUN='../../research/friday-snapshot/_late-after-window/run-20261204T213618Z__20261204T133618PT.json'
MULT={t['ticker']:t['reference']['scaled_ui_amount'] for t in json.load(open(RUN))['tickers']}
out={}
for t,p in POOLS.items():
    d=json.load(open(f'raw/{t}__gt-ohlcv-minute-nofill.json'))
    L=sorted(d['data']['attributes']['ohlcv_list'])
    ok=[c for c in L if CUT-LOOK<=c[0] and c[0]+59<CUT+0 and c[5]>0]
    ok=[c for c in ok if c[0]<CUT]
    if ok:
        c=ok[-1]; ts=dt.datetime.fromtimestamp(c[0],dt.UTC)
        out[t]={'status':'ok','pool':p,'candle_open_utc':ts.strftime('%Y-%m-%dT%H:%M:%SZ'),'candle_open_pt':(ts-dt.timedelta(hours=8)).strftime('%Y-%m-%dT%H:%M:%S-08:00'),
                'open':c[1],'high':c[2],'low':c[3],'close':c[4],'volume_usd':c[5],'price_used':c[4],'multiplier_used':MULT[t]['multiplier_used'],'multiplier_effective_utc':MULT[t]['new_multiplier_effective_at_utc'],'price_usd_per_ui_share':c[4]/MULT[t]['multiplier_used'],'stamp_note':'close of the minute candle; last trade is at or before candle open + 59 s'}
    else:
        out[t]={'status':'unavailable','pool':p,'reason':'no trade candle in 20:55:00-21:00:00Z'}
json.dump(out,open('reference.json','w'),indent=2)
for t,v in out.items(): print(t,v.get('candle_open_utc'),v.get('price_used'),v.get('price_usd_per_ui_share'),v.get('volume_usd'))
