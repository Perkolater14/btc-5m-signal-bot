const $ = id => document.getElementById(id);
const PM_BASE = "https://gateway.polymarket.us/v1";
let running=true, notifyOn=("Notification" in window && Notification.permission==="granted"), lastAlert="";
let candles=[], livePrice=null, livePriceTime=null, chartTf="live";
let chartFrame=0, chartWidth=0, chartHeight=0, chartDpr=0, smoothMax=null, smoothMin=null;
let activeMarketSlug="", activeEventSlug="", officialTarget=null, marketEndAt=null;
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
 let direction=score>0?"UP":score<0?"DOWN":"WAIT";
 const strength=Math.abs(score)>=3?"STRONG":Math.abs(score)===2?"MODERATE":Math.abs(score)===1?"WEAK":"NEUTRAL";
 return {price:close.at(-1),e9,e21,rv,mh,vr,score,direction,strength,reasons,change};
}
function log(msg){let el=$("log");let line=`${new Date().toLocaleTimeString()} · ${msg}`;el.textContent=(line+"\n"+(el.textContent==="No signals yet."?"":el.textContent)).split("\n").slice(0,8).join("\n");}
function aggregateCandles(rows,minutes){
 const map=new Map();
 rows.forEach(r=>{const t=Math.floor(Number(r[0])/(minutes*60000))*(minutes*60000);if(!map.has(t))map.set(t,[t,Number(r[1]),Number(r[2]),Number(r[3]),Number(r[4]),Number(r[5])||0]);else{const g=map.get(t);g[2]=Math.max(g[2],Number(r[2]));g[3]=Math.min(g[3],Number(r[3]));g[4]=Number(r[4]);g[5]+=Number(r[5])||0;}});
 return Array.from(map.values());
}
function scheduleChart(){
 if(chartFrame)return;
 chartFrame=requestAnimationFrame(()=>{chartFrame=0;drawChart();});
}
function drawChart(){
 const canvas=$("candleChart");if(!canvas)return;
 const rect=canvas.getBoundingClientRect(), dpr=Math.max(1,window.devicePixelRatio||1);
 const pixelW=Math.max(1,Math.round(rect.width*dpr)),pixelH=Math.max(1,Math.round(rect.height*dpr));
 if(pixelW!==chartWidth||pixelH!==chartHeight||dpr!==chartDpr){
  canvas.width=pixelW;canvas.height=pixelH;chartWidth=pixelW;chartHeight=pixelH;chartDpr=dpr;
 }
 const ctx=canvas.getContext("2d");if(!ctx){$("chartstatus").textContent="Chart canvas unavailable";return;}
 ctx.setTransform(dpr,0,0,dpr,0,0);
 const W=rect.width,H=rect.height;ctx.clearRect(0,0,W,H);
 if(!candles.length){$("chartstatus").textContent="Coinbase BTC-USD feed · waiting for candles";return;}
 let rows=chartTf==="live"?candles.slice():aggregateCandles(candles,chartTf);
 rows=rows.slice(-55);if(!rows.length)return;
 const highs=rows.map(r=>+r[2]),lows=rows.map(r=>+r[3]);
 const rawMax=Math.max(...highs),rawMin=Math.min(...lows),rawPad=(rawMax-rawMin)*.12||1;
 const targetMax=Math.max(rawMax+rawPad,officialTarget===null?rawMax:officialTarget+rawPad),targetMin=Math.min(rawMin-rawPad,officialTarget===null?rawMin:officialTarget-rawPad);
 if(smoothMax===null||smoothMin===null){smoothMax=targetMax;smoothMin=targetMin;}
 else{smoothMax+=(targetMax-smoothMax)*.16;smoothMin+=(targetMin-smoothMin)*.16;}
 const max=smoothMax,min=smoothMin,range=Math.max(1,max-min);
 const top=12,bottom=H-48,plotH=bottom-top,volTop=H-38,volH=25;
 const y=p=>top+(max-p)/range*plotH;
 const slots=55,xStep=W/slots,cw=Math.max(2,Math.min(9,xStep*.62)),offset=slots-rows.length;
 ctx.font="10px -apple-system, sans-serif";ctx.fillStyle="#91a1b8";ctx.strokeStyle="#26354b";ctx.lineWidth=1;
 for(let k=0;k<4;k++){const yy=top+k*plotH/3;ctx.beginPath();ctx.moveTo(0,yy);ctx.lineTo(W,yy);ctx.stroke();ctx.fillText(fmt(max-range*k/3),4,Math.max(10,yy-3));}
 const close=rows.map(r=>+r[4]),e9=ema(close,9),e21=ema(close,21),maxVol=Math.max(...rows.map(r=>+r[5]||0),1);
 rows.forEach((r,i)=>{
  const xx=(offset+i)*xStep+xStep/2,open=+r[1],high=+r[2],low=+r[3],cl=+r[4],up=cl>=open,color=up?"#25d695":"#ff657a";
  ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(xx,y(high));ctx.lineTo(xx,y(low));ctx.stroke();
  const yy=Math.min(y(open),y(cl)),hh=Math.max(1,Math.abs(y(open)-y(cl)));
  ctx.fillRect(xx-cw/2,yy,cw,hh);
  const vh=((+r[5]||0)/maxVol)*volH;ctx.globalAlpha=.55;ctx.fillRect(xx-cw/2,volTop+volH-vh,cw,Math.max(1,vh));ctx.globalAlpha=1;
 });
 const line=(vals,color)=>{ctx.strokeStyle=color;ctx.lineWidth=1.5;ctx.beginPath();vals.forEach((v,i)=>{const xx=(offset+i)*xStep+xStep/2,yy=y(v);if(i===0)ctx.moveTo(xx,yy);else ctx.lineTo(xx,yy);});ctx.stroke();};
 line(e9,"#f4c76a");line(e21,"#8ecaff");
 if(officialTarget!==null){const ty=y(officialTarget);ctx.save();ctx.strokeStyle="#f4c76a";ctx.lineWidth=1.5;ctx.setLineDash([6,4]);ctx.beginPath();ctx.moveTo(0,ty);ctx.lineTo(W,ty);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle="#f4c76a";ctx.font="bold 11px -apple-system, sans-serif";ctx.fillText("POLYMARKET TARGET $"+fmt(officialTarget),8,Math.max(12,ty-6));ctx.restore();}
 ctx.fillStyle="#91a1b8";ctx.fillText((chartTf==="live"?"LIVE":chartTf+" MIN")+" · "+rows.length+" candles",W-100,H-5);
 $("chartstatus").textContent=(chartTf==="live"?"LIVE TRADE-UPDATING CANDLE":chartTf+"-MINUTE VIEW")+" · "+new Date().toLocaleTimeString();
}
function render(a){
 if(livePrice===null)$("btc").textContent="$"+fmt(a.price);$("score").textContent=`${a.score>0?"+":""}${a.score} / 7`;
 $("rsi").textContent=a.rv===null?"—":a.rv.toFixed(1);
 $("ema").textContent=fmt(a.e9)+" / "+fmt(a.e21);
 $("macd").textContent=a.mh===null?"—":a.mh.toFixed(2);
 $("volume").textContent=a.vr.toFixed(2)+"×";
 $("signal").textContent=a.direction;$("signal").className="signal "+(a.direction==="UP"?"up":a.direction==="DOWN"?"down":"wait");
 $("reason").textContent=a.direction==="WAIT"?"No clear edge yet · waiting for stronger indicator and short-term momentum agreement.":a.strength+" directional bias · "+a.reasons.join(" · ");
 $("updated").textContent="Indicators calculated from latest 1-minute candle · score is not a win probability";
 drawChart();
 if(Math.abs(a.score)>=5&&a.direction!=="WAIT"&&a.direction!==lastAlert){if(notifyOn)sendAlert(a);else log(`${a.strength} ${a.direction} signal detected · enable alerts to receive notification`);lastAlert=a.direction;}if(a.direction==="WAIT")lastAlert="";
}
function setPmText(id,value){const el=$(id);if(el)el.textContent=value;}
function pmAmount(amount){if(amount===null||amount===undefined||amount.value===null||amount.value===undefined)return null;const n=Number(amount.value);return Number.isFinite(n)?n:null;}
function pmPrice(amount){const n=pmAmount(amount);return n===null?"No quote":"$"+n.toFixed(2)+" ("+(n*100).toFixed(0)+"¢)";}
async function fetchJson(url){const res=await fetch(url,{cache:"no-store",headers:{"Accept":"application/json"}});if(!res.ok)throw Error("HTTP "+res.status+" from public market data");return {data:await res.json(),headers:res.headers};}
function parseMarketStart(slug){
 const m=String(slug||"").match(/(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})z$/i);
 return m?Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5]):null;
}
function targetFrom(event,market){
 const readMeta=value=>{
  if(value&&typeof value==="object")return value;
  if(typeof value==="string"){try{return JSON.parse(value);}catch{return null;}}
  return null;
 };
 const em=readMeta(event?.eventMetadata)||readMeta(event?.metadata);
 const mm=readMeta(market?.eventMetadata)||readMeta(market?.metadata);
 const raw=em?.priceToBeat??mm?.priceToBeat??event?.priceToBeat??market?.priceToBeat;
 const n=Number(raw);
 return raw!==null&&raw!==undefined&&Number.isFinite(n)&&n>0?n:null;
}
async function findNextOpenMarket(afterSlug){
 const after=parseMarketStart(afterSlug);
 const result=await fetchJson(PM_BASE+"/search?query="+encodeURIComponent("BTC Up or Down 5m")+"&limit=50");
 const events=Array.isArray(result.data.events)?result.data.events:[];
 const candidates=[];
 for(const event of events){
  if(event.active!==true||event.closed!==false)continue;
  for(const market of (Array.isArray(event.markets)?event.markets:[])){
   if(market.status!=="MARKET_STATUS_OPEN"||!/^cpc-btc-updown-5m-/i.test(market.slug||""))continue;
   const start=parseMarketStart(market.slug);
   if(start===null||start===after||(after!==null&&start<=after))continue;
   candidates.push({event,market,start});
  }
 }
 candidates.sort((a,b)=>a.start-b.start);
 return candidates[0]||null;
}
function updateCountdown(){
 const el=$("countdown");if(!el)return;
 if(!marketEndAt){el.textContent="—";return;}
 const seconds=Math.max(0,Math.ceil((marketEndAt-Date.now())/1000));
 el.textContent=seconds===0?"Settling":Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0");
}
async function refreshBboOnly(){
 if(!activeMarketSlug)return;
 try{
  const result=await fetchJson(PM_BASE+"/markets/"+encodeURIComponent(activeMarketSlug)+"/bbo");
  const md=result.data.marketData||result.data;
  const bid=pmAmount(md.bestBid),ask=pmAmount(md.bestAsk);
  setPmText("pmBid",pmPrice(md.bestBid));setPmText("pmAsk",pmPrice(md.bestAsk));
  const age=result.headers.get("age");
  let checked="BBO refreshed: "+new Date().toLocaleTimeString();
  if(age)checked+=" · HTTP cache age: "+age+"s";
  setPmText("pmChecked",checked);
  const verified=md.state==="MARKET_STATE_OPEN";
  if(!verified)setPmText("pmStatus","CHECK STATUS");
  const qualifies=verified&&ask!==null&&ask<=0.40;
  setPmText("pmEntry",qualifies?"Entry condition met: best YES ask is at or below $0.40. Read-only indication; no order will be sent.":(ask===null?"Entry condition unavailable: no best YES ask.":"Entry condition not met: best YES ask is "+(ask===null?"unavailable":"$"+ask.toFixed(2))+"; maximum is $0.40."));
 }catch(e){
  setPmText("pmChecked","BBO refresh failed: "+e.message+" · full verification will retry");
  setPmText("pmStatus","STALE / CHECKING");
 }
}
async function fetchMarket(){
 const entered=$("slug").value.trim();if(!entered)return;
 setPmText("pmStatus","CHECKING");setPmText("pmMarketState","Checking…");setPmText("pmMarketSlug","—");setPmText("pmBid","—");setPmText("pmAsk","—");setPmText("pmTick","—");setPmText("pmMin","—");setPmText("pmEntry","Entry rule: waiting for verified ask");
 try{
  let event=null,market=null;
  try{
   const ev=await fetchJson(PM_BASE+"/events/slug/"+encodeURIComponent(entered));
   event=ev.data.event||ev.data;
   const markets=Array.isArray(event.markets)?event.markets:[];
   const opens=markets.filter(x=>x.status==="MARKET_STATUS_OPEN");
   if(opens.length===1)market=opens[0];
   else if(opens.length>1)throw Error("Event contains multiple open markets; refusing to guess.");
   else if(markets.length===1)market=markets[0];
  }catch(eventError){
   if(/multiple open markets/.test(eventError.message))throw eventError;
   const md=await fetchJson(PM_BASE+"/markets/"+encodeURIComponent(entered));
   market=md.data.market||md.data;
  }
  const isOpen=market?.status==="MARKET_STATUS_OPEN"&&(event?event.active===true&&event.closed===false:true);
  if(!isOpen){
   const previous=market?.slug||activeMarketSlug||entered;
   const next=await findNextOpenMarket(previous);
   if(!next)throw Error("Current market is closed and the next verified open BTC 5-minute market was not found. No market was guessed.");
   event=next.event;market=next.market;activeEventSlug=event.slug||"";
   if(activeEventSlug){$("slug").value=activeEventSlug;localStorage.setItem("btcSlug",activeEventSlug);}
   log("Automatically switched to "+market.slug);
  }else activeEventSlug=event?.slug||entered;
  if(!market?.slug||!/^cpc-btc-updown-5m-/i.test(market.slug))throw Error("Selected market is not a verified BTC 5-minute market.");
  if(activeMarketSlug&&activeMarketSlug!==market.slug){smoothMax=null;smoothMin=null;}
  activeMarketSlug=market.slug;setPmText("pmMarketSlug",market.slug);
  const tick=market.orderPriceMinTickSize,minimum=market.minimumTradeQty;
  setPmText("pmTick",tick===undefined?"Not supplied":tick);setPmText("pmMin",minimum===undefined?"Not supplied":minimum);
  setPmText("pmMarketState",market.status||"Status not supplied");
  const bboResult=await fetchJson(PM_BASE+"/markets/"+encodeURIComponent(market.slug)+"/bbo");
  const md=bboResult.data.marketData||bboResult.data;
  const bid=pmAmount(md.bestBid),ask=pmAmount(md.bestAsk);
  setPmText("pmBid",pmPrice(md.bestBid));setPmText("pmAsk",pmPrice(md.bestAsk));
  const eventOpen=event?event.active===true&&event.closed===false:true;
  const verifiedOpen=market.status==="MARKET_STATUS_OPEN"&&md.state==="MARKET_STATE_OPEN"&&eventOpen&&tick!==undefined&&minimum!==undefined;
  setPmText("pmStatus",verifiedOpen?"VERIFIED OPEN":"CHECK STATUS");
  const qualifies=verifiedOpen&&ask!==null&&ask<=0.40;
  setPmText("pmEntry",qualifies?"Entry condition met: best YES ask is at or below $0.40. Read-only indication; no order will be sent.":(ask===null?"Entry condition unavailable: no best YES ask.":"Entry condition not met: best YES ask is "+(ask===null?"unavailable":"$"+ask.toFixed(2))+"; maximum is $0.40."));
  officialTarget=targetFrom(event,market);
  setPmText("targetInfo",officialTarget===null?"Official target pending / unavailable":"$"+fmt(officialTarget));
  const endRaw=event?.endDate||market?.endDate||event?.endTime||market?.endTime;
  const parsedEnd=endRaw?Date.parse(endRaw):NaN,slugStart=parseMarketStart(market.slug);
  marketEndAt=Number.isFinite(parsedEnd)?parsedEnd:(slugStart===null?null:slugStart+300000);
  updateCountdown();scheduleChart();
  const age=bboResult.headers.get("age"),cache=bboResult.headers.get("cache-control");
  let checked="Checked: "+new Date().toLocaleString();if(age)checked+=" · HTTP cache age: "+age+"s";if(cache)checked+=" · "+cache;
  setPmText("pmChecked",checked);
  const details=[event?.title||event?.name||"BTC Up or Down 5m","BBO state: "+(md.state||"not supplied")];
  if(bid!==null&&ask!==null)details.push("Spread: "+((ask-bid)*100).toFixed(1)+"¢");
  details.push(officialTarget===null?"Official target not published in public event metadata":"Target from Polymarket event metadata");
  setPmText("market",details.join(" · "));
 }catch(e){
  officialTarget=null;marketEndAt=null;setPmText("targetInfo","Official target pending / unavailable");updateCountdown();scheduleChart();
  setPmText("pmStatus","UNVERIFIED");setPmText("pmMarketState","Unavailable");setPmText("market","Market verification failed: "+e.message+". No values have been assumed.");setPmText("pmChecked","Last attempt: "+new Date().toLocaleString());
 }
}
function sendAlert(a){
 const title=`BTC 5m signal: ${a.direction}`;
 const body=`BTC ${fmt(a.price)} · setup score ${a.score}/7. Directional signal, not a probability.`;
 if("Notification" in window && Notification.permission==="granted"){
   navigator.serviceWorker?.ready.then(reg=>reg.showNotification(title,{body,tag:"btc-signal"})).catch(()=>{});
 }
 log(`${a.direction} · $${fmt(a.price)} · score ${a.score}/5`);
}
let coinbaseSocket=null,coinbaseRetry=null,coinbaseCandles=[],coinbaseLastMinute=null,liveTicks=[];
async function seedCoinbaseCandles(){
 try{
  const end=new Date(),start=new Date(end.getTime()-5*60*60*1000);
  const url="https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=60&start="+encodeURIComponent(start.toISOString())+"&end="+encodeURIComponent(end.toISOString());
  const res=await fetch(url,{cache:"no-store",headers:{"Accept":"application/json"}});
  if(!res.ok)throw Error("Coinbase candle history HTTP "+res.status);
  const rows=await res.json();
  if(Array.isArray(rows))coinbaseCandles=rows.map(r=>[Number(r[0])*1000,Number(r[3]),Number(r[2]),Number(r[1]),Number(r[4]),Number(r[5])]).filter(r=>r.every(Number.isFinite)).sort((x,y)=>x[0]-y[0]).slice(-300);
  candles=coinbaseCandles.slice();scheduleChart();
 }catch(e){log("Coinbase history unavailable; building candles from live ticker: "+e.message);}
}
function onCoinbaseTicker(t){
 if(!running||t.type!=="ticker"||t.product_id!=="BTC-USD")return;
 const price=Number(t.price),stamp=Date.parse(t.time);
 if(!Number.isFinite(price)||!Number.isFinite(stamp))return;
 const minute=Math.floor(stamp/60000)*60000, size=Number(t.last_size)||0;
 let last=coinbaseCandles.at(-1);
 if(!last||last[0]!==minute){
  last=[minute,price,price,price,price,size];coinbaseCandles.push(last);
 }else{
  last[2]=Math.max(last[2],price);last[3]=Math.min(last[3],price);last[4]=price;last[5]+=size;
 }
 if(coinbaseCandles.length>300)coinbaseCandles=coinbaseCandles.slice(-300);
 candles=coinbaseCandles.slice();livePrice=price;livePriceTime=stamp;
 liveTicks.push([stamp,price]);
 const cutoff=stamp-300000;while(liveTicks.length&&liveTicks[0][0]<cutoff)liveTicks.shift();
 $("btc").textContent="$"+fmt(price);
 $("connection").textContent="COINBASE LIVE · PROXY";
 scheduleChart();
}
function priceAtOrBefore(timestamp){
 let found=null;
 for(const tick of liveTicks){if(tick[0]<=timestamp)found=tick;else break;}
 return found;
}
function updateLiveCall(){
 if(!running)return;
 const now=Date.now(),age=livePriceTime===null?Infinity:now-livePriceTime;
 const wait=(reason)=>{
  $("signal").textContent="WAIT";$("signal").className="signal wait";
  $("reason").textContent=reason;$("updated").textContent="Updated "+new Date(now).toLocaleTimeString()+" · no actionable call";
  lastAlert="";
 };
 if(livePrice===null||age>5000){
  wait(livePrice===null?"Waiting for Coinbase BTC-USD ticker.":"Price feed is stale ("+Math.round(age/1000)+"s old). No prediction until fresh data returns.");
  $("connection").textContent="COINBASE STALE · WAIT";return;
 }
 if(candles.length<35){wait("Warming up indicators ("+candles.length+"/35 one-minute candles).");return;}
 const a=analyze(candles),extra=[];
 const sample=(seconds)=>priceAtOrBefore(now-seconds*1000);
 const ret=(seconds)=>{const p=sample(seconds);return p&&p[1]>0?(livePrice-p[1])/p[1]*100:null;};
 const m15=ret(15),m30=ret(30),m60=ret(60),m180=ret(180);
 // Score only independent evidence; short-term thresholds are expressed in percent.
 let score=0;
 const add=(condition,weight,label)=>{if(condition){score+=weight;extra.push(label);}};
 if(a.e9>a.e21)add(true,2,"1m EMA trend bullish");
 else if(a.e9<a.e21)add(true,-2,"1m EMA trend bearish");
 if(a.mh!==null)add(a.mh>0?true:false,a.mh>0?1:-1,a.mh>0?"MACD bullish":"MACD bearish");
 if(a.rv!==null){
  if(a.rv>=52&&a.rv<=68)add(true,1,"RSI confirms bullish momentum");
  else if(a.rv<=48&&a.rv>=32)add(true,-1,"RSI confirms bearish momentum");
  else if(a.rv>75||a.rv<25)extra.push("RSI extreme · reversal risk");
 }
 const momentum=(value,threshold,weight,label)=>{
  if(value===null)return;
  if(value>=threshold)add(true,weight,label+" +"+value.toFixed(3)+"%");
  else if(value<=-threshold)add(true,-weight,label+" "+value.toFixed(3)+"%");
 };
 momentum(m15,0.008,1,"15s");
 momentum(m30,0.015,2,"30s");
 momentum(m60,0.025,1,"1m");
 momentum(m180,0.045,1,"3m");
 if(a.vr>=1.2&&m30!==null&&Math.abs(m30)>=0.015){
  add(true,m30>0?1:-1,"Volume confirms short-term move");
 }
 let targetBias=null,targetGap=null;
 if(officialTarget!==null&&officialTarget>0){
  targetGap=(livePrice-officialTarget)/officialTarget*100;
  // A small neutral band avoids treating tiny proxy/benchmark differences as an edge.
  if(Math.abs(targetGap)>=0.015){
   targetBias=targetGap>0?"UP":"DOWN";
   add(true,targetGap>0?1:-1,"Price "+(targetGap>0?"above":"below")+" Polymarket target ("+targetGap.toFixed(3)+"%)");
  }else extra.push("Near Polymarket target · direction uncertain");
 }
 score=Math.max(-8,Math.min(8,score));
 const bullishConfirmed=m15!==null&&m30!==null&&m15>=0.008&&m30>=0.015;
 const bearishConfirmed=m15!==null&&m30!==null&&m15<=-0.008&&m30<=-0.015;
 // Symmetric trigger: a bearish setup uses the same thresholds as a bullish setup.
 let direction=score>=4&&bullishConfirmed?"UP":score<=-4&&bearishConfirmed?"DOWN":"WAIT";
 // Do not issue a confident call when the official target context contradicts the momentum score.
 if(targetBias&&direction!=="WAIT"&&targetBias!==direction&&Math.abs(targetGap)<0.05)direction="WAIT";
 const quality=direction==="WAIT"?"NO CLEAR EDGE":Math.abs(score)>=6?"HIGH AGREEMENT":"MODERATE AGREEMENT";
 a.score=score;a.direction=direction;a.strength=quality;a.reasons=extra;
 render(a);
 $("score").textContent=(score>0?"+":"")+score+" / 8";
 $("reason").textContent=direction==="WAIT"?"WAIT · signals are mixed, weak, or lack 15s/30s confirmation. "+extra.join(" · "):quality+" · "+extra.join(" · ");
 $("updated").textContent="Recomputed every second · Coinbase proxy · tick age "+Math.max(0,Math.round(age/1000))+"s · agreement is not a win probability";
}
function connectCoinbase(){
 if(coinbaseRetry){clearTimeout(coinbaseRetry);coinbaseRetry=null;}
 try{
  coinbaseSocket?.close();
  coinbaseSocket=new WebSocket("wss://ws-feed.exchange.coinbase.com");
  $("connection").textContent="CONNECTING COINBASE…";
  coinbaseSocket.onopen=()=>{
   coinbaseSocket.send(JSON.stringify({type:"subscribe",product_ids:["BTC-USD"],channels:["ticker","heartbeat"]}));
   $("connection").textContent="COINBASE LIVE · PROXY";log("Connected to Coinbase BTC-USD WebSocket.");
  };
  coinbaseSocket.onmessage=event=>{try{onCoinbaseTicker(JSON.parse(event.data));}catch(e){log("Coinbase message parse error.");}};
  coinbaseSocket.onerror=()=>{$("connection").textContent="COINBASE CONNECTION ERROR";};
  coinbaseSocket.onclose=()=>{
   $("connection").textContent="COINBASE RECONNECTING…";
   if(running)coinbaseRetry=setTimeout(connectCoinbase,3000);
  };
 }catch(e){
  $("connection").textContent="COINBASE UNAVAILABLE";
  coinbaseRetry=setTimeout(connectCoinbase,5000);
 }
}
function cycle(){}
function setChartTf(tf){chartTf=tf;smoothMax=null;smoothMin=null;["tfLive","tf1","tf5","tf15"].forEach(id=>$(id).classList.toggle("active",(id==="tfLive"&&tf==="live")||(id==="tf1"&&tf===1)||(id==="tf5"&&tf===5)||(id==="tf15"&&tf===15)));drawChart();}
$("tfLive").onclick=()=>setChartTf("live");
$("tf1").onclick=()=>setChartTf(1);
$("tf5").onclick=()=>setChartTf(5);
$("tf15").onclick=()=>setChartTf(15);
window.addEventListener("resize",()=>{chartWidth=0;chartHeight=0;smoothMax=null;smoothMin=null;scheduleChart();});
$("save").onclick=()=>{localStorage.setItem("btcSlug",$("slug").value.trim());fetchMarket();};
$("open").onclick=()=>{const s=$("slug").value.trim();if(s)window.open("https://polymarket.us/event/"+encodeURIComponent(s),"_blank","noopener");};
$("notify").onclick=async()=>{
 if(!("Notification" in window)){ $("alertstatus").textContent="Notifications are not supported in this browser.";return;}
 const p=await Notification.requestPermission();notifyOn=p==="granted";
 $("alertstatus").textContent=notifyOn?"Alerts enabled while this page is open. Keep this dashboard open for alerts.":"Notification permission: "+p;
};
$("toggle").onclick=()=>{running=!running;$("toggle").textContent=running?"Pause monitor":"Resume monitor";if(running)connectCoinbase();else coinbaseSocket?.close();};
const saved=localStorage.getItem("btcSlug");if(saved)$("slug").value=saved;
if("serviceWorker" in navigator)navigator.serviceWorker.register("./sw.js").catch(()=>{});
$("alertstatus").textContent=notifyOn?"Alerts are enabled. Monitoring while this page is open.":"Tap Enable alerts to allow iPhone notifications.";
seedCoinbaseCandles();connectCoinbase();fetchMarket();setInterval(fetchMarket,30000);setInterval(refreshBboOnly,1000);setInterval(updateCountdown,1000);setInterval(updateLiveCall,1000);
