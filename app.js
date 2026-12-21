const $ = id => document.getElementById(id);
const COINBASE = "https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=60";
const PM_BASE = "https://gateway.polymarket.us/v1/market/slug/";
let running=true, notifyOn=false, lastAlert="", lastCandle=0;
let candles=[], livePrice=null, livePriceTime=null, tickerSocket=null, tickerReconnect=null;
const fmt = n => Number(n).toLocaleString("en-US",{maximumFractionDigits:2});
function ema(values, period){let k=2/(period+1), out=[]; values.forEach((v,i)=>out.push(i? v*k+out[i-1]*(1-k):v));return out;}
function rsi(values, period=14){if(values.length<=period)return null;let gains=0,losses=0;for(let i=values.length-period;i<values.length;i++){let d=values[i]-values[i-1];if(d>0)gains+=d;else losses+=-d;}if(losses===0)return 100;return 100-100/(1+(gains/period)/(losses/period));}
function macdHist(values){if(values.length<35)return null;let e12=ema(values,12),e26=ema(values,26),line=e12.map((v,i)=>v-e26[i]),sig=ema(line,9);return line.at(-1)-sig.at(-1);}
function analyze(rows){
 const close=rows.map(r=>Number(r[4])), vols=rows.map(r=>Number(r[5]));
 const e9=ema(close,9).at(-1), e21=ema(close,21).at(-1), rv=rsi(close), mh=macdHist(close);
 const vavg=vols.slice(-21,-1).reduce((a,b)=>a+b,0)/20, vr=vols.at(-1)/Math.max(vavg,1e-9);
 const change=(close.at(-1)-close.at(-4))/close.at(-4)*100;
 let score=0, reasons=[];
 if(e9>e21){score++;reasons.push("EMA 9 above EMA 21");}else{score--;reasons.push("EMA 9 below EMA 21");}
 if(mh>0){score++;reasons.push("MACD histogram positive");}else if(mh<0){score--;reasons.push("MACD histogram negative");}
 if(rv!==null){if(rv>52&&rv<72){score++;reasons.push("RSI supports bullish momentum");}else if(rv<48&&rv>28){score--;reasons.push("RSI supports bearish momentum");}}
 if(change>0.025)score++;else if(change< -0.025)score--;
 if(vr>1.15){if(change>0)score++;else if(change<0)score--;}
 let direction="WAIT";if(score>=3)direction="UP";if(score<=-3)direction="DOWN";
 return {price:close.at(-1),e9,e21,rv,mh,vr,score,direction,reasons,change};
}
function log(msg){let el=$("log");let line=`${new Date().toLocaleTimeString()} · ${msg}`;el.textContent=(line+"\n"+(el.textContent==="No signals yet."?"":el.textContent)).split("\n").slice(0,8).join("\n");}
function connectLiveTicker(){
 if(tickerSocket && (tickerSocket.readyState===WebSocket.OPEN || tickerSocket.readyState===WebSocket.CONNECTING))return;
 try{
  tickerSocket=new WebSocket("wss://ws-feed.exchange.coinbase.com");
  tickerSocket.onopen=()=>{
   tickerSocket.send(JSON.stringify({type:"subscribe",product_ids:["BTC-USD"],channels:["ticker"]}));
   $("connection").textContent="CONNECTING LIVE BTC STREAM";
  };
  tickerSocket.onmessage=(event)=>{
   try{
    const msg=JSON.parse(event.data);
    if(msg.type==="ticker"&&msg.product_id==="BTC-USD"){
     const p=Number(msg.price);
     if(Number.isFinite(p)){
      livePrice=p;livePriceTime=new Date();
      $("btc").textContent="$"+fmt(p);
      $("updated").textContent="LIVE TRADE · "+livePriceTime.toLocaleTimeString()+" · indicators use 1-minute candles";
      $("connection").textContent="BTC LIVE STREAM CONNECTED";
     }
    }
   }catch(e){}
  };
  tickerSocket.onerror=()=>{$("connection").textContent="LIVE STREAM ISSUE · RECONNECTING";};
  tickerSocket.onclose=()=>{
   $("connection").textContent="LIVE STREAM DISCONNECTED · RECONNECTING";
   clearTimeout(tickerReconnect);tickerReconnect=setTimeout(connectLiveTicker,3000);
  };
 }catch(e){
  $("connection").textContent="LIVE STREAM UNAVAILABLE";
  clearTimeout(tickerReconnect);tickerReconnect=setTimeout(connectLiveTicker,5000);
 }
}
async function fetchCandles(){
 const res=await fetch(COINBASE,{cache:"no-store",headers:{"Accept":"application/json"}});if(!res.ok)throw Error("BTC price feed returned HTTP "+res.status);const raw=await res.json();
 if(!Array.isArray(raw)||raw.length<35)throw Error("BTC price feed returned too little candle data");
 // Coinbase candles: [time, low, high, open, close, volume], newest first.
 candles=raw.slice().sort((a,b)=>a[0]-b[0]).map(c=>[c[0]*1000,c[3],c[2],c[1],c[4],c[5]]);
 const a=analyze(candles);render(a);return a;
}
function render(a){
 if(livePrice===null)$("btc").textContent="$"+fmt(a.price);$("score").textContent=`${a.score>0?"+":""}${a.score} / 5`;
 $("rsi").textContent=a.rv===null?"—":a.rv.toFixed(1);
 $("ema").textContent=fmt(a.e9)+" / "+fmt(a.e21);
 $("macd").textContent=a.mh===null?"—":a.mh.toFixed(2);
 $("volume").textContent=a.vr.toFixed(2)+"×";
 $("signal").textContent=a.direction;$("signal").className="signal "+(a.direction==="UP"?"up":a.direction==="DOWN"?"down":"wait");
 $("reason").textContent=a.direction==="WAIT"?"Indicators do not agree strongly enough. No alert.":a.reasons.join(" · ");
 $("updated").textContent="Indicators calculated from latest 1-minute candle · score is not a win probability";
 $("connection").textContent="BTC DATA LIVE";
 const candleTime=Number(candles.at(-1)[0]);
 if(candleTime!==lastCandle){lastCandle=candleTime;if(a.direction!=="WAIT"&&notifyOn&&a.direction!==lastAlert){sendAlert(a);lastAlert=a.direction;}if(a.direction==="WAIT")lastAlert="";}
}
async function fetchMarket(){
 const slug=$("slug").value.trim();if(!slug)return;
 try{
  const res=await fetch(PM_BASE+encodeURIComponent(slug),{cache:"no-store"});
  if(!res.ok)throw Error("Market lookup returned "+res.status);
  const data=await res.json(), m=data.market||data;
  const sides=m.marketSides||[];
  const labels=sides.map(s=>`${s.description||s.identifier||"Outcome"}: ${s.price??s.quote?.value??"—"}`).join(" · ");
  const ptb=m.assetPriceTerms?.priceToBeat?.value;
  $("market").textContent=(labels||"Market loaded; outcome prices not present in response")+(ptb?` · Price to beat: $${fmt(ptb)}`:"");
 }catch(e){$("market").textContent="Market lookup unavailable: "+e.message+" (BTC signals still work).";}
}
function sendAlert(a){
 const title=`BTC 5m signal: ${a.direction}`;
 const body=`BTC $${fmt(a.price)} · setup score ${a.score}/5. Not a probability.`;
 if("Notification" in window && Notification.permission==="granted"){
   navigator.serviceWorker?.ready.then(reg=>reg.showNotification(title,{body,tag:"btc-signal"})).catch(()=>{});
 }
 log(`${a.direction} · $${fmt(a.price)} · score ${a.score}/5`);
}
async function cycle(){if(!running)return;try{await fetchCandles();if(!tickerSocket||tickerSocket.readyState===WebSocket.CLOSED)connectLiveTicker();}catch(e){$("connection").textContent="DATA ERROR";$("reason").textContent="BTC candle feed error: "+e.message;} }
$("save").onclick=()=>{localStorage.setItem("btcSlug",$("slug").value.trim());fetchMarket();};
$("open").onclick=()=>{const s=$("slug").value.trim();if(s)window.open("https://polymarket.us/event/"+encodeURIComponent(s),"_blank","noopener");};
$("notify").onclick=async()=>{
 if(!("Notification" in window)){ $("alertstatus").textContent="Notifications are not supported in this browser.";return;}
 const p=await Notification.requestPermission();notifyOn=p==="granted";
 $("alertstatus").textContent=notifyOn?"Alerts enabled while this page is active.":"Notification permission: "+p;
};
$("toggle").onclick=()=>{running=!running;$("toggle").textContent=running?"Pause monitor":"Resume monitor";if(running)cycle();};
const saved=localStorage.getItem("btcSlug");if(saved)$("slug").value=saved;
if("serviceWorker" in navigator)navigator.serviceWorker.register("./sw.js").catch(()=>{});
fetchMarket();connectLiveTicker();cycle();setInterval(cycle,5000);setInterval(fetchMarket,30000);
