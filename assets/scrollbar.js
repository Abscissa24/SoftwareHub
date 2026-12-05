/* Custom thick scrollbar that matches the site. Desktop (mouse) only; touch devices keep their native one.
   Hides the browser's default page scrollbar and draws a draggable gradient thumb instead. */
(function(){
  if(!matchMedia("(hover:hover) and (pointer:fine)").matches)return;
  var d=document,r=d.documentElement,st=d.createElement("style");
  st.textContent="*{scrollbar-width:thin;scrollbar-color:var(--acc,#2f6df6) transparent}html{scrollbar-width:none}html::-webkit-scrollbar,body::-webkit-scrollbar{display:none}"+
  ".sbar{position:fixed;top:0;right:0;bottom:8px;width:20px;z-index:4;opacity:.6;transition:opacity .25s}"+
  ".sbar[hidden]{display:none}.sbar:hover,.sbar.act,.sbar.drag{opacity:1}@media(max-width:820px){.sbar{display:none!important}}"+
  ".sbar i{position:absolute;left:5px;right:5px;border-radius:99px;background:linear-gradient(180deg,var(--acc,#2f6df6),var(--acc2,#0ea5e9));box-shadow:0 0 14px -2px var(--acc,#2f6df6);transition:left .15s,right .15s;cursor:grab}"+
  ".sbar:hover i,.sbar.drag i{left:3px;right:3px}.sbar.drag i{cursor:grabbing}@media print{.sbar{display:none}}";
  d.head.appendChild(st);
  var bar=d.createElement("div"),th=d.createElement("i"),tm;bar.className="sbar";bar.setAttribute("aria-hidden","true");bar.appendChild(th);d.body.appendChild(bar);
  var H=0,V=0,T=0,TH=0;
  function upd(){
    var hd=d.querySelector("header"),top=hd?hd.offsetHeight+6:8;bar.style.top=top+"px";
    H=r.scrollHeight;V=r.clientHeight;TH=bar.clientHeight;
    if(H<=V+1||TH<80){bar.hidden=true;return}
    bar.hidden=false;T=Math.max(56,TH*V/H);
    th.style.height=T+"px";th.style.top=(scrollY/(H-V))*(TH-T)+"px";
  }
  addEventListener("scroll",function(){upd();bar.classList.add("act");clearTimeout(tm);tm=setTimeout(function(){bar.classList.remove("act")},900)},{passive:true});
  addEventListener("resize",upd);
  if(window.ResizeObserver){new ResizeObserver(upd).observe(d.body)}
  addEventListener("load",upd);
  var sy=0,s0=0;
  th.addEventListener("pointerdown",function(e){e.preventDefault();th.setPointerCapture(e.pointerId);bar.classList.add("drag");sy=e.clientY;s0=scrollY;r.style.scrollBehavior="auto"});
  th.addEventListener("pointermove",function(e){if(!bar.classList.contains("drag"))return;scrollTo(0,s0+(e.clientY-sy)*(H-V)/(TH-T))});
  function end(){bar.classList.remove("drag");r.style.scrollBehavior=""}
  th.addEventListener("pointerup",end);th.addEventListener("pointercancel",end);
  bar.addEventListener("pointerdown",function(e){if(e.target!==bar)return;scrollTo({top:((e.clientY-bar.getBoundingClientRect().top)/TH)*(H-V),behavior:"smooth"})});
  upd();
})();
