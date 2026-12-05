/* Abscissa Technologies: shared site script.
   SETTINGS: fill these in when ready. Empty means the feature stays off. */
var SITE_CONFIG={
  WHATSAPP:"27733536084",          // business WhatsApp number, digits only with country code, e.g. "27821234567"
  TURNSTILE_SITEKEY:"", // Cloudflare Turnstile site key (public). Also set TURNSTILE_SECRET on the worker.
  CF_ANALYTICS_TOKEN:"",// Cloudflare Web Analytics token (cookie-free). Optional.
  API:"https://hub-api.abscissa24.workers.dev"
};
(function(){
  var C=SITE_CONFIG,d=document,THS=["Auto","Light","Dark"];
  function th(){var v="Auto";try{v=localStorage.getItem("hub-theme")||"Auto"}catch(e){}return THS.indexOf(v)>-1?v:"Auto"}
  function add(src,attrs){var s=d.createElement("script");s.src=src;s.async=true;for(var k in attrs)s.setAttribute(k,attrs[k]);d.head.appendChild(s)}

  // theme (same saved choice as the Software Hub): sun, moon, or the system's icon with an "A" badge when Auto
  function togIco(m){var dk=m==="Dark"||(m==="Auto"&&matchMedia("(prefers-color-scheme: dark)").matches), s=dk?'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/></svg>':'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'; return s+(m==="Auto"?'<b>A</b>':'')}
  var tg=d.getElementById("tog");
  function paint(){var m=th();tg.innerHTML=togIco(m);tg.title="Theme: "+m;tg.setAttribute("aria-label","Colour theme: "+m+". Click to change.")}
  if(tg){paint();tg.addEventListener("click",function(){
    var n=THS[(THS.indexOf(th())+1)%3],r=d.documentElement;
    try{localStorage.setItem("hub-theme",n)}catch(e){}
    if(n==="Auto")r.removeAttribute("data-theme");else r.setAttribute("data-theme",n.toLowerCase());paint()});
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change",paint)}

  // optional images (screenshots) disappear cleanly if missing; footer year
  function drop(i){(i.closest(".vis")||i).remove()}
  d.addEventListener("error",function(e){if(e.target.tagName==="IMG"&&e.target.hasAttribute("data-opt"))drop(e.target)},true);
  d.querySelectorAll("img[data-opt]").forEach(function(i){if(i.complete&&!i.naturalWidth)drop(i)});
  var yr=d.getElementById("yr");if(yr)yr.textContent=new Date().getFullYear();

  // header turns glassy only once the page scrolls, so it never cuts the background
  var hd0=d.querySelector("header");function sc(){if(hd0)hd0.classList.toggle("scrolled",scrollY>8)}addEventListener("scroll",sc,{passive:true});sc();

  // mobile menu
  var mb=d.getElementById("menu"),hd=d.querySelector("header");
  if(mb&&hd){
    mb.addEventListener("click",function(){var o=hd.classList.toggle("open");mb.setAttribute("aria-expanded",o)});
    d.querySelectorAll("#nav a").forEach(function(a){a.addEventListener("click",function(){hd.classList.remove("open");mb.setAttribute("aria-expanded","false")})});
  }

  // WhatsApp (frontend ready; appears only once a number is set)
  if(/^\d{8,15}$/.test(C.WHATSAPP)){
    var u="https://wa.me/"+C.WHATSAPP+"?text="+encodeURIComponent("Hi Abscissa Technologies, I would like to talk about a project.");
    var f=d.getElementById("wa");if(f){f.href=u;f.hidden=false}
    var g=d.getElementById("wa2");if(g){g.href=u;g.hidden=false}
  }

  // Konami code (up, up, down, down, left, right, left, right, b, a) opens the developer console
  (function(){var q=["arrowup","arrowup","arrowdown","arrowdown","arrowleft","arrowright","arrowleft","arrowright","b","a"],i=0;
    d.addEventListener("keydown",function(e){var t=e.target&&e.target.tagName;if(t==="INPUT"||t==="TEXTAREA"||t==="SELECT")return;
      var k=String(e.key).toLowerCase();i=k===q[i]?i+1:(k===q[0]?1:0);if(i===q.length){i=0;location.href="/console/"}})})();

  // optional cookie-free analytics
  if(C.CF_ANALYTICS_TOKEN)add("https://static.cloudflareinsights.com/beacon.min.js",{"data-cf-beacon":JSON.stringify({token:C.CF_ANALYTICS_TOKEN})});

  // enquiry form
  var f=d.getElementById("cf");if(!f)return;
  if(C.TURNSTILE_SITEKEY){
    var t=d.createElement("div");t.className="cf-turnstile";t.setAttribute("data-sitekey",C.TURNSTILE_SITEKEY);
    f.querySelector("button[type=submit]").before(t);add("https://challenges.cloudflare.com/turnstile/v0/api.js",{defer:""});
  }
  f.addEventListener("submit",function(e){
    e.preventDefault();var m=d.getElementById("fm"),x=new FormData(f);
    if(x.get("website"))return;
    var n=(x.get("name")||"").trim(),em=(x.get("email")||"").trim(),msg=(x.get("message")||"").trim();
    if(!n||!msg||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)){m.textContent="Please fill in your name, a valid email and a message.";return}
    if(C.TURNSTILE_SITEKEY&&!x.get("cf-turnstile-response")){m.textContent="Please complete the verification check.";return}
    m.textContent="Sending…";
    var body="From: "+n+"\nProject type: "+(x.get("type")||"Not specified")+"\nTimeline: "+(x.get("timeline")||"Not specified")+"\n\n"+msg;
    fetch(C.API+"/feedback",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({app:"Abscissa website enquiry",version:"",os:"",email:em,message:body,token:x.get("cf-turnstile-response")||""})})
     .then(function(r){if(!r.ok)throw 0;m.textContent="Thank you. We have your message and will reply within one business day.";f.reset();if(window.turnstile)try{turnstile.reset()}catch(e){}})
     .catch(function(){m.textContent="Sorry, that did not send. Please email info@abscissa.co.za instead."});
  });
})();
