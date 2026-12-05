/* Abscissa console: Overview, Inbox, Reviews, Subscribers. Talks to the worker with a Bearer token kept only in this tab. */
(function(){
if(window.top!==window.self){document.documentElement.remove();return}
var d=document,$=function(i){return d.getElementById(i)},API=SITE_CONFIG.API,KEY="abs-console",data={},tab="ov";
function h(t,c,k){var e=d.createElement(t);if(c)e.className=c;(k||[]).forEach(function(x){if(x!=null)e.append(x)});return e}
function btn(txt,cls,fn,href){var b=h(href?"a":"button",cls);b.textContent=txt;if(href){b.href=href}else{b.type="button";b.onclick=fn}return b}
function tok(){try{return sessionStorage.getItem(KEY)||""}catch(e){return ""}}
function when(t){var x=new Date(Number(t));return isNaN(x)?"":x.toLocaleString("en-ZA",{dateStyle:"medium",timeStyle:"short"})}
function api(path,opt){opt=opt||{};opt.headers={Authorization:"Bearer "+tok(),"Content-Type":"application/json"};
  return fetch(API+"/admin/"+path,opt).then(function(r){if(r.status===429)throw new Error("Too many attempts. Try again later.");if(r.status===404||r.status===401)throw new Error("auth");
    return r.json().then(function(j){if(!r.ok)throw new Error(j.error||"Request failed");return j})})}
function signOut(msg){try{sessionStorage.removeItem(KEY)}catch(e){}$("app").hidden=true;$("login").hidden=false;$("le").textContent=msg||"";$("tok").value=""}
function fail(e){if(e.message==="auth")signOut("Session expired. Sign in again.");else $("view").replaceChildren(h("p","empty err",[e.message]))}

function load(){return Promise.all([api("feedback"),api("reviews"),api("subscribers"),api("overview")]).then(function(r){data={fb:r[0],rv:r[1],sb:r[2],ov:r[3]};show(tab)})}
function show(t){tab=t;d.querySelectorAll(".tab").forEach(function(b){b.setAttribute("aria-selected",b.dataset.t===t)});
  var v=$("view");v.replaceChildren();({ov:ovw,in:inbox,rv:reviews,sb:subs})[t](v)}
function del(type,key,done){if(!confirm("Delete this permanently?"))return;api("delete",{method:"POST",body:JSON.stringify({type:type,key:key})}).then(function(){data[type==="fb"?"fb":type==="rev"?"rv":"sb"]=data[type==="fb"?"fb":type==="rev"?"rv":"sb"].filter(function(x){return x.key!==key});show(tab)}).catch(fail)}
var isEnq=function(x){return x.app==="Abscissa website enquiry"};

function ovw(v){
  var o=data.ov,st=h("div","stats");
  [[data.fb.filter(isEnq).length,"Enquiries"],[data.fb.filter(function(x){return!isEnq(x)}).length,"Problem reports"],[data.rv.length,"Reviews"],[data.sb.length,"Subscribers"]].forEach(function(s){st.append(h("div","card stat",[h("b","",[String(s[0])]),h("span","",[s[1]])]))});
  v.append(st,h("p","sec",["Apps and updates"]));
  o.apps.forEach(function(a){
    var msg=h("p","note"),row=h("div","card item app"),info=h("div","",[h("h3","",[a.name]),
      h("p","note",["Latest release "+(a.latest||"unknown")+" · last notified "+(a.notified||"never")+" · "+a.subscribers+" subscriber"+(a.subscribers===1?"":"s")]),msg]);
    var b=btn("Send test to "+o.notifyTo,"b2",function(){b.disabled=true;msg.className="note";msg.textContent="Sending…";
      api("test-update",{method:"POST",body:JSON.stringify({repo:a.repo})}).then(function(r){msg.className="note ok";msg.textContent="Sent "+r.version+" to "+r.to+" only. Subscribers were not emailed."}).catch(function(e){if(e.message==="auth")return fail(e);msg.className="note err";msg.textContent=e.message}).then(function(){b.disabled=false})});
    row.append(info,b);v.append(row)});
  v.append(h("p","sec",["Live check"]));
  var lm=h("p","note"),lb=btn("Check releases and email subscribers","b2",function(){
    if(!confirm("This emails real subscribers about any app with a new release. Continue?"))return;lb.disabled=true;lm.textContent="Checking…";
    api("run",{method:"POST"}).then(function(r){lm.className="note ok";lm.textContent=r.map(function(x){return x.repo.split("/")[1]+": "+x.status+(x.sent!=null?" ("+x.sent+" sent)":"")}).join(" · ");return load()}).catch(function(e){lm.className="note err";lm.textContent=e.message}).then(function(){lb.disabled=false})});
  v.append(h("div","card item",[h("p","note",["Runs the hourly check now. Only sends if an app has a release subscribers have not been told about."]),h("div","acts",[lb]),lm]));
  v.append(h("p","sec",["Status"]),h("p","note",["Email "+(o.mail?"configured":"NOT configured")+" · Bot protection "+(o.turnstile?"on":"off")+" · Notifications go to "+o.notifyTo]));
}

function bar(v,ph,cb,extra){var i=h("input");i.placeholder=ph;i.setAttribute("aria-label",ph);i.oninput=function(){cb(i.value.toLowerCase())};var b=h("div","bar",[i]);if(extra)b.append(extra);v.append(b);return i}
function inbox(v){
  var list=h("div"),sel=h("select");[["all","All messages"],["enq","Enquiries"],["rep","Problem reports"]].forEach(function(o){var op=h("option");op.value=o[0];op.textContent=o[1];sel.append(op)});
  var q="";function draw(){list.replaceChildren();var rows=data.fb.filter(function(x){return(sel.value==="all"||(sel.value==="enq")===isEnq(x))&&(JSON.stringify(x).toLowerCase().indexOf(q)>-1)});
    if(!rows.length)list.append(h("p","empty",["Nothing here."]));
    rows.forEach(function(x){var enq=isEnq(x),acts=h("div","acts");
      if(x.email)acts.append(btn("Reply","b2",null,"mailto:"+x.email+"?subject="+encodeURIComponent(enq?"Re: your enquiry to Abscissa Technologies":"Re: your problem report")));
      acts.append(btn("Delete","b2 del",function(){del("fb",x.key)}));
      list.append(h("div","card item",[h("div","meta",[h("span","badge",[enq?"Enquiry":"Problem report"]),enq?null:x.app,enq?null:(x.version?"v"+x.version:null),enq?null:x.os,x.email,when(x.t)]),h("p","msg",[x.message]),acts]))})}
  sel.onchange=draw;bar(v,"Search messages",function(s){q=s;draw()},sel);v.append(list);draw()}
function reviews(v){
  var list=h("div"),q="";function draw(){list.replaceChildren();var rows=data.rv.filter(function(x){return JSON.stringify(x).toLowerCase().indexOf(q)>-1});
    if(!rows.length)list.append(h("p","empty",["No reviews yet."]));
    rows.forEach(function(x){list.append(h("div","card item",[h("div","meta",[h("span","badge",[x.app||"App"]),"★".repeat(+x.rating||0)+"☆".repeat(5-(+x.rating||0)),x.email||"No email",when(x.t)]),h("p","msg",[x.message]),h("div","acts",[btn("Delete","b2 del",function(){del("rev",x.key)})])]))})}
  bar(v,"Search reviews",function(s){q=s;draw()});v.append(list);draw()}
function subs(v){
  var list=h("div"),q="";function draw(){list.replaceChildren();var rows=data.sb.filter(function(x){return x.key.toLowerCase().indexOf(q)>-1});
    if(!rows.length)list.append(h("p","empty",["No subscribers."]));
    rows.forEach(function(x){var p=x.key.split(":"),mail=p.slice(2).join(":");list.append(h("div","sub",[h("span","",[mail+" · "+(x.app||p[1].split("/")[1])+" · "+when(x.t)]),btn("Remove","b2 del",function(){del("sub",x.key)})]))})}
  var cp=btn("Copy emails","b2",function(){navigator.clipboard.writeText(data.sb.map(function(x){return x.key.split(":").slice(2).join(":")}).join(", ")).then(function(){cp.textContent="Copied"})});
  bar(v,"Search subscribers",function(s){q=s;draw()},cp);v.append(list);draw()}

$("lf").addEventListener("submit",function(e){e.preventDefault();$("le").textContent="";var t=$("tok").value.trim();try{sessionStorage.setItem(KEY,t)}catch(x){}
  api("check").then(function(){$("login").hidden=true;$("app").hidden=false;return load()}).catch(function(x){signOut(x.message==="auth"?"That token was not accepted.":x.message)})});
$("out").onclick=function(){signOut("")};
d.querySelectorAll(".tab").forEach(function(b){b.onclick=function(){show(b.dataset.t)}});
if(tok())api("check").then(function(){$("login").hidden=true;$("app").hidden=false;return load()}).catch(function(){signOut("")});
})();
