#!/usr/bin/env python3
"""Cross-check the primary candle per token against (1) a second pool's last in-window trade candle and (2) CoinGecko's 21:00:00Z point,
then price $100 of Friday-reference shares at the live Jupiter sell quote. Needs network for the Jupiter quote (saved to raw/)."""
import json, urllib.request, datetime as dt, math, time, glob, sys
if not glob.glob('raw/*__gt-ohlcv-minute-pool*.json'):
    sys.exit("raw CoinGecko and GeckoTerminal responses are deleted within 24 hours of a fetch (CoinGecko's hackathon rule), so this cannot re-run; the committed verification.json is the record")
CUT=1796418000
ref=json.load(open('reference.json'))
MINT={'NVDAx':'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh','SPYx':'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W','CRCLx':'XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1','TSLAx':'XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB','QQQx':'Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ','AAPLx':'XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp'}
CG={'NVDAx':'nvidia-xstock','SPYx':'sp500-xstock','CRCLx':'circle-xstock','TSLAx':'tesla-xstock','QQQx':'nasdaq-xstock','AAPLx':'apple-xstock'}
SECOND={'NVDAx':'pool2','SPYx':'pool2','CRCLx':'pool2','TSLAx':'pool3','QQQx':'pool2','AAPLx':'pool2'}
USDC='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
def last_trade(path):
    L=sorted(json.load(open(path))['data']['attributes']['ohlcv_list'])
    c=[x for x in L if CUT-300<=x[0]<CUT and x[5]>0]
    if not c: c=[x for x in L if x[0]<CUT and x[5]>0][-1:]; far=True
    else: far=False
    return (c[-1],far) if c else (None,None)
out={}
for t,r in ref.items():
    raw=r['price_used']; ui=r['price_usd_per_ui_share']; m=r['multiplier_used']
    c2,far=last_trade(f"raw/{t}__gt-ohlcv-minute-{SECOND[t]}.json")
    cg=json.load(open(f'raw/{CG[t]}__cg-market-chart-range.json'))['prices']
    cgp=[p for p in cg if p[0]==CUT*1000][0][1]
    o={'primary_raw':raw,'primary_ui':ui,'multiplier':m,'candle_open_utc':r['candle_open_utc'],'primary_volume_usd':r['volume_usd']}
    if c2:
        o['second_pool_candle_open_utc']=dt.datetime.fromtimestamp(c2[0],dt.UTC).strftime('%H:%M:%SZ'); o['second_pool_close_raw']=c2[4]; o['second_pool_volume_usd']=c2[5]
        o['second_pool_diff_pct']=100*(c2[4]/raw-1); o['second_pool_outside_5min']=far
    o['coingecko_21_00_00Z']=cgp; o['coingecko_diff_vs_ui_pct']=100*(cgp/ui-1); o['coingecko_diff_vs_raw_pct']=100*(cgp/raw-1)
    # $100 of Friday-reference shares -> raw tokens (multiplier cancels: ui=100/ui_price, raw=ui/m)
    ui_sh=100/ui; raw_amt=math.floor(100/raw*1e8)
    o['shares_ui_for_100']=ui_sh; o['raw_token_amount']=str(raw_amt)
    url=f"https://lite-api.jup.ag/swap/v1/quote?inputMint={MINT[t]}&outputMint={USDC}&amount={raw_amt}&slippageBps=50"
    body=urllib.request.urlopen(url,timeout=20).read().decode()
    open(f'raw/{t}__jupiter-sell-quote.json','w').write(body); open(f'raw/{t}__jupiter-sell-quote.url','w').write(url+'\n')
    q=json.loads(body); o['jupiter_out_usdc']=int(q['outAmount'])/1e6; o['jupiter_price_impact_pct']=q.get('priceImpactPct')
    o['quote_fetched_pt']=dt.datetime.now(dt.timezone(dt.timedelta(hours=-8))).strftime('%Y-%m-%dT%H:%M:%S-08:00')
    o['sell_quote_vs_100_pct']=100*(o['jupiter_out_usdc']/100-1)
    pas = (c2 is not None and abs(o['second_pool_diff_pct'])<1) and abs(o['coingecko_diff_vs_ui_pct'])<1 and r['status']=='ok'
    o['pass']=bool(pas); out[t]=o; time.sleep(2)
json.dump(out,open('verification.json','w'),indent=2)
for t,o in out.items():
    print(t,'PASS' if o['pass'] else 'FAIL',f"ui {o['primary_ui']:.4f} raw {o['primary_raw']:.4f} p2 {o.get('second_pool_candle_open_utc')} {o.get('second_pool_close_raw',0):.3f} ({o.get('second_pool_diff_pct',0):+.2f}%) CG {o['coingecko_21_00_00Z']:.3f} vsUI {o['coingecko_diff_vs_ui_pct']:+.2f}% vsRaw {o['coingecko_diff_vs_raw_pct']:+.2f}% | shares {o['shares_ui_for_100']:.6f} raw {o['raw_token_amount']} -> ${o['jupiter_out_usdc']:.4f} ({o['sell_quote_vs_100_pct']:+.2f}%) impact {o['jupiter_price_impact_pct']} @ {o['quote_fetched_pt']}")
