/* Runs first on every page: saved theme (shared across the site) and redirects for old links. */
(function(){try{var v=localStorage.getItem("hub-theme");if(v==="Light"||v==="Dark")document.documentElement.setAttribute("data-theme",v.toLowerCase())}catch(e){}
var h=location.hash,p=location.pathname.replace(/\/$/,""),m=h.match(/^#(ccu|rt)$/);
if(m)location.replace("/software/"+m[1]+"/");
else if(h==="#console")location.replace("/console/");
else if(/^#(privacy|licence)$/.test(h))location.replace("/"+h.slice(1)+"/");
else if(p==="/software")location.replace("/#products")})();
